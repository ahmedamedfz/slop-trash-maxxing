import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  getMachineHopperCapacity,
  MACHINE_DEFS,
  MACHINE_IDS,
} from '../sim/config/machines';
import { WORLD_ZONES, type GameState, type MachineId, type PadId } from '../sim/types';
import { StationCompoundsManager } from './stationCompounds';
import type { ProceduralTextureSet } from './textures';
import { ToolHubManager } from './toolHub';

const ALL_PAD_IDS = Object.keys(WORLD_ZONES) as PadId[];
const _dummy = new THREE.Object3D();
const _tmpCol = new THREE.Color();

/**
 * Building yaw (radians around +Y) where local -Z = solid back wall (facing outward)
 * and local +Z = open front & overhead fascia signboard (facing inward toward roads/arena).
 */
const FACILITY_YAW: Readonly<Record<
  'lapak_loak' | 'warung_p3k' | 'pos_bot_preview' | MachineId,
  number
>> = {
  warung_p3k: Math.PI / 2, // Back wall West (-X), open front East (+X)
  lapak_loak: (3 * Math.PI) / 4, // Back wall SW, open front NE
  composter: Math.PI / 2, // Back wall West (-X), open front East (+X)
  washer: Math.PI / 2, // Back wall West (-X), open front East (+X)
  thrift: Math.PI / 2, // Back wall West (-X), open front East (+X)
  crusher: (3 * Math.PI) / 4, // Back wall SW, open front NE
  pos_bot_preview: Math.PI, // Back wall South (+Z), open front North (-Z)
  press_rdf: Math.PI, // Back wall South (+Z), open front North (-Z)
};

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
  public readonly stationCompounds: StationCompoundsManager;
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

    // Tier 2.5 Pos Pekerja / Bot preview pad (Netralisasi B3)
    this.buildPosBotPreview(textures);

    // Unified crisp 2× tall front fascia signboards for all 8 facilities (1 draw call total!)
    this.buildFacilitySignboardAtlas();

    // Warm Night Work-Lamp bulbs on Lapak Loak, Warung P3K, and Tempat Singgah (1 draw call!)
    this.workLampMat = this.buildNightWorkLamps();

    // 22 specialized stations across 5 Koridor Barat-Selatan compounds + 45 I/O floor pads (4 draw calls!)
    this.stationCompounds = new StationCompoundsManager();
    this.group.add(this.stationCompounds.group);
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
    root.rotation.y = FACILITY_YAW.lapak_loak; // Back wall SW, open front NE
    root.name = 'pad_lapak_loak';

    // Concrete platform + 2× tall canopy support poles + fascia backing batched into 1 InstancedMesh (1 draw call)
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const frameMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.86,
        side: THREE.FrontSide,
      }),
    );
    const frameParts: Array<[number, number, number, number, number, number, string]> = [
      [0, 0.14, 0, 5.2, 0.28, 4.0, '#94a3b8'],
      [-2.35, 2.85, -1.75, 0.22, 5.5, 0.22, '#78350f'],
      [2.35, 2.85, -1.75, 0.22, 5.5, 0.22, '#78350f'],
      [-2.35, 2.65, 1.7, 0.22, 5.1, 0.22, '#78350f'],
      [2.35, 2.65, 1.7, 0.22, 5.1, 0.22, '#78350f'],
      // Overhead crossbeam for hanging scale
      [0, 4.15, 0.75, 4.8, 0.18, 0.18, '#78350f'],
      // High front fascia signboard backing board
      [0, 4.95, 1.72, 5.1, 1.24, 0.14, '#0f172a'],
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

    // 2× tall corrugated metal solid back wall (local -Z -> faces SW outward)
    const wallGeo = this.trackGeo(new THREE.BoxGeometry(4.8, 4.95, 0.26));
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedAlbedo,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.15,
        roughness: 0.62,
        metalness: 0.45,
        side: THREE.FrontSide,
      }),
    );
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, 2.72, -1.9);
    wall.castShadow = true;
    wall.receiveShadow = true;
    root.add(wall);

    // Vibrant blue tarp canopy pitched forward at ~5.75m height
    const tarpGeo = this.trackGeo(new THREE.BoxGeometry(5.6, 0.18, 4.5));
    const tarpMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.blueTarpAlbedo,
        bumpMap: textures.blueTarpBump,
        bumpScale: 0.08,
        roughness: 0.55,
        side: THREE.FrontSide,
      }),
    );
    const tarp = new THREE.Mesh(tarpGeo, tarpMat);
    tarp.position.set(0, 5.72, -0.05);
    tarp.rotation.x = 0.14;
    tarp.castShadow = true;
    root.add(tarp);

    // Hanging scale ("timbangan") suspended from crossbeam (1 draw call)
    const scalePivot = new THREE.Group();
    scalePivot.position.set(0.95, 4.05, 0.75);
    const dialGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.16, 12);
    dialGeo.rotateX(Math.PI / 2);
    const scaleGeo = this.trackGeo(
      mergeColoredParts([
        { geo: new THREE.CylinderGeometry(0.04, 0.04, 1.35, 6), color: '#475569', py: -0.68 },
        { geo: dialGeo, color: '#ef4444', py: -1.4 },
        { geo: new THREE.CylinderGeometry(0.52, 0.42, 0.14, 12), color: '#e2e8f0', py: -2.2 },
      ]),
    );
    const scaleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.35,
        metalness: 0.55,
        side: THREE.FrontSide,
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
    root.rotation.y = FACILITY_YAW.warung_p3k; // Solid back wall West (-X), open front East (+X)
    root.name = 'pad_warung_p3k';

    // 1. 2× tall warm wooden warung structure + crisp white Kotak P3K with red cross (+) in 1 InstancedMesh!
    // Local -Z = solid back wall (West), local +Z = open front & counter (East)
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.78,
        side: THREE.FrontSide,
      }),
    );
    const boxParts: Array<[number, number, number, number, number, number, string]> = [
      // Deck
      [0, 0.12, 0, 5.0, 0.24, 3.8, '#a8a29e'],
      // 2× tall solid back wall at local -Z (West)
      [0, 2.6, -1.72, 4.7, 4.75, 0.22, '#b08968'],
      // Service counter facing local +Z (East)
      [-0.45, 0.62, -0.35, 3.2, 0.94, 0.74, '#92400e'],
      [-0.45, 1.13, -0.35, 3.38, 0.1, 0.9, '#d4a373'],
      // 4 tall timber posts (~5.3m tall)
      [-2.25, 2.75, -1.72, 0.22, 5.3, 0.22, '#78350f'],
      [2.25, 2.75, -1.72, 0.22, 5.3, 0.22, '#78350f'],
      [-2.25, 2.6, 1.65, 0.22, 5.0, 0.22, '#78350f'],
      [2.25, 2.6, 1.65, 0.22, 5.0, 0.22, '#78350f'],
      // High front fascia signboard backing board
      [0, 4.95, 1.72, 5.0, 1.24, 0.14, '#0f172a'],
      // Customer bench on open front (+Z)
      [-0.45, 0.48, 0.85, 2.6, 0.1, 0.44, '#b45309'],
      [-1.45, 0.24, 0.85, 0.14, 0.44, 0.38, '#78350f'],
      [0.55, 0.24, 0.85, 0.14, 0.44, 0.38, '#78350f'],
      // Wall-mounted P3K cabinet + red cross on back wall facing +Z
      [1.4, 2.15, -1.5, 0.95, 0.82, 0.28, '#f8fafc'],
      [1.4, 2.15, -1.35, 0.52, 0.14, 0.04, '#ef4444'],
      [1.4, 2.15, -1.35, 0.14, 0.52, 0.04, '#ef4444'],
      // Countertop P3K kit box + red cross
      [0.82, 1.34, -0.35, 0.48, 0.34, 0.34, '#f8fafc'],
      [0.82, 1.34, -0.17, 0.26, 0.08, 0.03, '#ef4444'],
      [0.82, 1.34, -0.17, 0.08, 0.26, 0.03, '#ef4444'],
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

    // 2. 2× tall striped tropical warung awning roof (~5.65m high)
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

    const awningGeo = this.trackGeo(new THREE.BoxGeometry(5.4, 0.18, 4.3));
    const awningMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: awningTex,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.08,
        roughness: 0.56,
        side: THREE.FrontSide,
      }),
    );
    const awning = new THREE.Mesh(awningGeo, awningMat);
    awning.position.set(0, 5.64, 0.0);
    awning.rotation.x = 0.12;
    awning.castShadow = true;
    root.add(awning);

    // 3. Coffee thermos & colorful cups on the counter (1 InstancedMesh)
    const cylGeo = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    const propMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.32,
        metalness: 0.25,
        side: THREE.FrontSide,
      }),
    );
    const drinkProps: Array<[number, number, number, number, number, number, string]> = [
      [-1.45, 1.44, -0.38, 0.22, 0.54, 0.22, '#ef4444'],
      [-1.45, 1.74, -0.38, 0.16, 0.1, 0.16, '#cbd5e1'],
      [-0.85, 1.29, -0.26, 0.15, 0.24, 0.15, '#f59e0b'],
      [-0.5, 1.29, -0.32, 0.15, 0.24, 0.15, '#78350f'],
      [-0.12, 1.29, -0.24, 0.15, 0.24, 0.15, '#22c55e'],
      [0.35, 1.38, -0.42, 0.14, 0.42, 0.14, '#eab308'],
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

    this.group.add(root);
  }

  private buildLockedMachinesInstanced(): THREE.InstancedMesh {
    // 3 boxes per locked machine (2× tall translucent blueprint shell + roof frame + high caution fascia),
    // all 5 machines in 1 single InstancedMesh!
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.42,
        roughness: 0.45,
        side: THREE.FrontSide,
      }),
    );
    const inst = new THREE.InstancedMesh(boxGeo, mat, MACHINE_IDS.length * 3);
    inst.count = 0;
    this.group.add(inst);
    return inst;
  }

  private buildFacilitySignboardAtlas(): void {
    // Unified 4×2 CanvasTexture atlas (2048×256) for all 8 high-mounted front fascia signboards (1 draw call!)
    const specs: Array<{
      id: keyof typeof FACILITY_YAW;
      title: string;
      subtitle: string;
      accent: string;
    }> = [
      {
        id: 'lapak_loak',
        title: 'LAPAK LOAK BANG UDIN',
        subtitle: 'TIMBANG & JUAL SAMPAH [F]',
        accent: '#38bdf8',
      },
      {
        id: 'warung_p3k',
        title: 'WARUNG KOPI & POS P3K',
        subtitle: 'KOPI · JAMU · OBAT LUKA [F]',
        accent: '#ef4444',
      },
      {
        id: 'composter',
        title: 'PLANT KOMPOSTING',
        subtitle: 'KOMPOS & MAGGOT BSF [F]',
        accent: MACHINE_DEFS.composter.accentHex,
      },
      {
        id: 'washer',
        title: 'PUSAT CUCI LIMBAH',
        subtitle: 'BERSIHKAN SAMPAH KOTOR [F]',
        accent: MACHINE_DEFS.washer.accentHex,
      },
      {
        id: 'thrift',
        title: 'PUSAT GARMEN THRIFT',
        subtitle: 'OLAH TEKSTIL & KAIN [F]',
        accent: MACHINE_DEFS.thrift.accentHex,
      },
      {
        id: 'crusher',
        title: 'SMELTER LOGAM BEKAS',
        subtitle: 'PRES LOGAM & KACA [F]',
        accent: MACHINE_DEFS.crusher.accentHex,
      },
      {
        id: 'press_rdf',
        title: 'PLANT BIJIH PLASTIK',
        subtitle: 'PRESS RDF & PELLET [F]',
        accent: MACHINE_DEFS.press_rdf.accentHex,
      },
      {
        id: 'pos_bot_preview',
        title: 'NETRALISASI ZAT B3',
        subtitle: 'TIER 2.5 · POS PEKERJA & BOT',
        accent: '#facc15',
      },
    ];

    const cols = 4;
    const rows = 2;
    const slotW = 512;
    const slotH = 128;
    const canvas = document.createElement('canvas');
    canvas.width = cols * slotW;
    canvas.height = rows * slotH;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      for (let i = 0; i < specs.length; i++) {
        const sp = specs[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const ox = col * slotW;
        const oy = row * slotH;

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(ox, oy, slotW, slotH);
        ctx.fillStyle = sp.accent;
        ctx.fillRect(ox, oy, slotW, 16);
        ctx.strokeStyle = sp.accent;
        ctx.lineWidth = 6;
        ctx.strokeRect(ox + 3, oy + 3, slotW - 6, slotH - 6);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 34px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(sp.title, ox + slotW / 2, oy + 54);

        ctx.fillStyle = '#fde047';
        ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.fillText(sp.subtitle, ox + slotW / 2, oy + 96);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(tex);

    const quads: THREE.BufferGeometry[] = [];
    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const zone = WORLD_ZONES[sp.id];
      const yaw = FACILITY_YAW[sp.id];
      const col = i % cols;
      const row = Math.floor(i / cols);

      const g = new THREE.PlaneGeometry(4.85, 1.16).toNonIndexed();
      const uvAttr = g.getAttribute('uv');
      const uMin = col / cols;
      const uMax = (col + 1) / cols;
      // Canvas Y=0 is top (V=1 in Three.js)
      const vMax = 1 - row / rows;
      const vMin = 1 - (row + 1) / rows;
      for (let k = 0; k < uvAttr.count; k++) {
        const u = uvAttr.getX(k);
        const v = uvAttr.getY(k);
        uvAttr.setXY(k, uMin + u * (uMax - uMin), vMin + v * (vMax - vMin));
      }

      // Position high on front fascia (local +Z = +1.82, y = 4.95), then rotate by building yaw & place at zone
      g.translate(0, 4.95, 1.82);
      g.rotateY(yaw);
      g.translate(zone.x, 0, zone.z);
      quads.push(g);
    }

    const merged = mergeGeometries(quads, false);
    for (let i = 0; i < quads.length; i++) {
      quads[i].dispose();
    }
    if (!merged) {
      throw new Error('Failed to merge facility fascia signboard atlas');
    }
    this.trackGeo(merged);

    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
    );
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'FacilityFasciaSignboardAtlas';
    this.group.add(mesh);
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
      // Lapak Loak 2× tall canopy work-lamps
      [loak.x - 1.1, 5.1, loak.z - 0.6],
      [loak.x + 1.1, 5.1, loak.z + 0.6],
      // Warung P3K 2× tall awning warm bulbs
      [warung.x + 0.65, 5.05, warung.z - 1.2],
      [warung.x + 0.65, 5.05, warung.z + 1.2],
      // Tempat Singgah / Pos Alat 2× tall work-lamps (1 per rack bay)
      [WORLD_ZONES.rack_bags.x, 5.35, rackZ - 0.2],
      [WORLD_ZONES.rack_ppe.x, 5.35, rackZ - 0.2],
      [WORLD_ZONES.rack_tools.x, 5.35, rackZ - 0.2],
      [WORLD_ZONES.rack_carts.x, 5.35, rackZ - 0.2],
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

    // 2 lightweight non-shadow-casting warm PointLights that softly illuminate 2× tall shelters at night
    const lightPositions: Array<[number, number, number]> = [
      [loak.x, 5.4, (loak.z + warung.z) * 0.5],
      [(WORLD_ZONES.rack_bags.x + WORLD_ZONES.rack_carts.x) * 0.5, 5.4, rackZ - 0.4],
    ];
    for (let i = 0; i < lightPositions.length; i++) {
      const [px, py, pz] = lightPositions[i];
      const pl = new THREE.PointLight('#ffcf70', 0, 20, 1.4);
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
    sprite.scale.set(2.85, 0.98, 1);
    sprite.position.set(0, 6.85, 0);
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
    root.rotation.y = FACILITY_YAW[id]; // Solid back wall outward (-Z), open front inward (+Z)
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
        side: THREE.FrontSide,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#cbd5e1',
        roughness: 0.38,
        metalness: 0.72,
        side: THREE.FrontSide,
      }),
    );
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: def.accentHex,
        roughness: 0.35,
        metalness: 0.35,
        side: THREE.FrontSide,
      }),
    );

    // Shared 2× tall open-front industrial bay shell (~5.8m tall, solid back wall on local -Z, open front +Z)
    const bayShellParts = (): Array<{
      geo: THREE.BufferGeometry;
      color: string;
      px?: number;
      py?: number;
      pz?: number;
    }> => [
      // Foundation slab
      { geo: new THREE.BoxGeometry(5.0, 0.28, 4.0), color: '#94a3b8', py: 0.14 },
      // Solid 2× tall industrial back wall (local -Z facing outward)
      { geo: new THREE.BoxGeometry(4.8, 5.0, 0.26), color: '#475569', py: 2.74, pz: -1.86 },
      // 4 tall steel H-pillars
      { geo: new THREE.BoxGeometry(0.24, 5.5, 0.24), color: '#334155', px: -2.3, py: 2.9, pz: -1.75 },
      { geo: new THREE.BoxGeometry(0.24, 5.5, 0.24), color: '#334155', px: 2.3, py: 2.9, pz: -1.75 },
      { geo: new THREE.BoxGeometry(0.24, 5.4, 0.24), color: '#334155', px: -2.3, py: 2.85, pz: 1.72 },
      { geo: new THREE.BoxGeometry(0.24, 5.4, 0.24), color: '#334155', px: 2.3, py: 2.85, pz: 1.72 },
      // High industrial canopy roof (~5.78m)
      { geo: new THREE.BoxGeometry(5.5, 0.26, 4.4), color: def.accentHex, py: 5.78 },
      // Front fascia signboard backing bar
      { geo: new THREE.BoxGeometry(5.05, 1.24, 0.14), color: '#0f172a', py: 4.95, pz: 1.72 },
    ];

    let animatedPart: THREE.Object3D;
    let baseAnimY = 2.2;

    if (id === 'washer') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          ...bayShellParts(),
          { geo: new THREE.BoxGeometry(2.8, 3.2, 2.2), color: def.accentHex, py: 1.85, pz: -0.25 },
        ]),
      );
      const body = new THREE.Mesh(staticGeo, bodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      activeGroup.add(body);

      const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.95, 0.95, 0.6, 14));
      drumGeo.rotateX(Math.PI / 2);
      const drum = new THREE.Mesh(drumGeo, steelMat);
      drum.position.set(0, 2.05, 0.95);
      activeGroup.add(drum);
      animatedPart = drum;
      baseAnimY = 2.05;
    } else if (id === 'composter') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          ...bayShellParts(),
          { geo: new THREE.BoxGeometry(3.0, 1.5, 1.9), color: '#cbd5e1', py: 1.0, pz: -0.15 },
        ]),
      );
      const cradle = new THREE.Mesh(staticGeo, bodyMat);
      cradle.castShadow = true;
      cradle.receiveShadow = true;
      activeGroup.add(cradle);

      const binGeo = this.trackGeo(new THREE.CylinderGeometry(1.05, 1.05, 2.8, 12));
      binGeo.rotateZ(Math.PI / 2);
      const bin = new THREE.Mesh(binGeo, accentMat);
      bin.position.set(0, 2.45, -0.1);
      bin.castShadow = true;
      activeGroup.add(bin);
      animatedPart = bin;
      baseAnimY = 2.45;
    } else if (id === 'crusher') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          ...bayShellParts(),
          { geo: new THREE.BoxGeometry(3.0, 3.8, 2.2), color: def.accentHex, py: 2.15, pz: -0.25 },
        ]),
      );
      const frame = new THREE.Mesh(staticGeo, bodyMat);
      frame.castShadow = true;
      frame.receiveShadow = true;
      activeGroup.add(frame);

      const ramGeo = this.trackGeo(new THREE.BoxGeometry(1.9, 1.15, 1.5));
      const ram = new THREE.Mesh(ramGeo, steelMat);
      ram.position.set(0, 2.5, 0.45);
      ram.castShadow = true;
      activeGroup.add(ram);
      animatedPart = ram;
      baseAnimY = 2.5;
    } else if (id === 'thrift') {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          ...bayShellParts(),
          { geo: new THREE.BoxGeometry(3.4, 0.24, 2.4), color: '#e2e8f0', py: 3.65, pz: -0.1 },
        ]),
      );
      const awning = new THREE.Mesh(staticGeo, bodyMat);
      awning.castShadow = true;
      awning.receiveShadow = true;
      activeGroup.add(awning);

      const rackGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 1.9, 0.65));
      const rackMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#f4a261',
          roughness: 0.85,
          side: THREE.FrontSide,
        }),
      );
      const rack = new THREE.Mesh(rackGeo, rackMat);
      rack.position.set(0, 1.85, 0);
      rack.castShadow = true;
      activeGroup.add(rack);
      animatedPart = rack;
      baseAnimY = 1.85;
    } else {
      const staticGeo = this.trackGeo(
        mergeColoredParts([
          ...bayShellParts(),
          { geo: new THREE.BoxGeometry(3.1, 3.9, 2.3), color: def.accentHex, py: 2.2, pz: -0.2 },
        ]),
      );
      const press = new THREE.Mesh(staticGeo, bodyMat);
      press.castShadow = true;
      press.receiveShadow = true;
      activeGroup.add(press);

      const platenGeo = this.trackGeo(new THREE.CylinderGeometry(0.85, 0.85, 0.85, 12));
      const platen = new THREE.Mesh(platenGeo, steelMat);
      platen.position.set(0, 2.55, 0.55);
      platen.castShadow = true;
      activeGroup.add(platen);
      animatedPart = platen;
      baseAnimY = 2.55;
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
    root.rotation.y = FACILITY_YAW.pos_bot_preview; // Back wall South (+Z), open front North (-Z)
    root.name = 'pad_pos_bot_preview';

    const slabGeo = this.trackGeo(new THREE.BoxGeometry(5.0, 0.24, 4.0));
    const slabMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.hazardStripeAlbedo,
        roughness: 0.7,
        side: THREE.FrontSide,
      }),
    );
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.y = 0.12;
    slab.receiveShadow = true;
    root.add(slab);

    // 2× tall Netralisasi B3 / Tier 2.5 open-front shelter + stylized bot containment monolith (1 draw call!)
    const botGeo = this.trackGeo(
      mergeColoredParts([
        // Solid back wall on local -Z (South)
        { geo: new THREE.BoxGeometry(4.8, 5.0, 0.26), color: '#475569', py: 2.74, pz: -1.86 },
        // 4 tall steel corner pillars
        { geo: new THREE.BoxGeometry(0.24, 5.5, 0.24), color: '#334155', px: -2.3, py: 2.9, pz: -1.75 },
        { geo: new THREE.BoxGeometry(0.24, 5.5, 0.24), color: '#334155', px: 2.3, py: 2.9, pz: -1.75 },
        { geo: new THREE.BoxGeometry(0.24, 5.4, 0.24), color: '#334155', px: -2.3, py: 2.85, pz: 1.72 },
        { geo: new THREE.BoxGeometry(0.24, 5.4, 0.24), color: '#334155', px: 2.3, py: 2.85, pz: 1.72 },
        // High roof slab (~5.78m)
        { geo: new THREE.BoxGeometry(5.5, 0.26, 4.4), color: '#eab308', py: 5.78 },
        // Front fascia signboard backing bar
        { geo: new THREE.BoxGeometry(5.05, 1.24, 0.14), color: '#0f172a', py: 4.95, pz: 1.72 },
        // Tall B3 containment pedestal + bot head + glowing cyan visor facing local +Z (North)
        { geo: new THREE.BoxGeometry(1.5, 1.9, 1.3), color: '#475569', py: 1.15, pz: -0.2 },
        { geo: new THREE.BoxGeometry(1.35, 1.15, 1.1), color: '#64748b', py: 2.7, pz: -0.2 },
        { geo: new THREE.BoxGeometry(1.02, 0.34, 0.14), color: '#38bdf8', py: 2.78, pz: 0.38 },
      ]),
    );
    const botMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.35,
        metalness: 0.58,
        side: THREE.FrontSide,
      }),
    );
    const botMesh = new THREE.Mesh(botGeo, botMat);
    botMesh.castShadow = true;
    root.add(botMesh);

    this.group.add(root);
  }

  /**
   * Synchronizes Tempat Singgah, locked/unlocked machine visuals, live world-space gauges,
   * processing animations (distance-culled), and warm night work-lamps (zero per-frame heap allocations).
   */
  public syncFacilities(
    state: GameState,
    dt: number,
    nightFactor = 0,
    camX?: number,
    camZ?: number,
    isAerial = false,
  ): void {
    this.elapsed += dt;

    if (this.scalePanPivot) {
      const loak = WORLD_ZONES.lapak_loak;
      const nearLoak =
        isAerial ||
        camX === undefined ||
        camZ === undefined ||
        (loak.x - camX) * (loak.x - camX) + (loak.z - camZ) * (loak.z - camZ) <= 55 * 55;
      if (nearLoak) {
        this.scalePanPivot.rotation.z = Math.sin(this.elapsed * 2.1) * 0.07;
      }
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

    // Sync 22-station compound shells & roof status beacons (falls back to serialized facilityWorld)
    this.stationCompounds.sync(dt, null, state.facilityWorld ?? null);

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

      // Update shared active beacon InstancedMesh (mounted above 2× tall roof at y = 6.25)
      const bScale = busy ? 1.05 + Math.sin(this.elapsed * 8.0 + i) * 0.22 : 0.85;
      _dummy.position.set(zone.x, 6.25, zone.z);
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

      // Animation culling: skip distant mechanical animations (> 65m from camera in gameplay mode)
      const nearCam =
        isAerial ||
        camX === undefined ||
        camZ === undefined ||
        (zone.x - camX) * (zone.x - camX) + (zone.z - camZ) * (zone.z - camZ) <= 65 * 65;

      if (nearCam) {
        if (id === 'washer') {
          rig.animatedPart.rotation.z += dt * speed;
        } else if (id === 'composter') {
          rig.animatedPart.rotation.x += dt * speed * 0.7;
        } else if (id === 'crusher') {
          rig.animatedPart.position.y =
            rig.baseAnimY + Math.sin(this.elapsed * speed * 1.4) * (busy ? 0.55 : 0.08);
        } else if (id === 'thrift') {
          rig.animatedPart.rotation.y =
            Math.sin(this.elapsed * speed * 0.6) * (busy ? 0.28 : 0.06);
        } else {
          rig.animatedPart.position.y =
            rig.baseAnimY + Math.sin(this.elapsed * speed * 1.2) * (busy ? 0.5 : 0.06);
        }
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

    // Rebuild locked machines InstancedMesh ONLY when lock mask changes (2× tall blueprint shells!)
    if (lockedMask !== this.lastLockedMask) {
      this.lastLockedMask = lockedMask;
      let count = 0;
      for (let i = 0; i < MACHINE_IDS.length; i++) {
        if ((lockedMask & (1 << i)) === 0) continue;
        const id = MACHINE_IDS[i];
        const zone = WORLD_ZONES[id];
        const accent = MACHINE_DEFS[id].accentHex;
        const yaw = FACILITY_YAW[id];

        // 1. 2× tall translucent blueprint building volume (~4.8m tall)
        _dummy.position.set(zone.x, 2.45, zone.z);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(4.8, 4.7, 3.8);
        _dummy.updateMatrix();
        this.lockedMachinesInst.setMatrixAt(count, _dummy.matrix);
        _tmpCol.set(accent);
        this.lockedMachinesInst.setColorAt(count, _tmpCol);
        count++;

        // 2. High blueprint roof cap (~5.65m)
        _dummy.position.set(zone.x, 5.65, zone.z);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(5.3, 0.28, 4.2);
        _dummy.updateMatrix();
        this.lockedMachinesInst.setMatrixAt(count, _dummy.matrix);
        _tmpCol.set('#94a3b8');
        this.lockedMachinesInst.setColorAt(count, _tmpCol);
        count++;

        // 3. High front caution fascia bar backing the signboard
        const fx = zone.x + Math.sin(yaw) * 1.72;
        const fz = zone.z + Math.cos(yaw) * 1.72;
        _dummy.position.set(fx, 4.95, fz);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.set(5.05, 1.24, 0.16);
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
    this.stationCompounds.dispose();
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
