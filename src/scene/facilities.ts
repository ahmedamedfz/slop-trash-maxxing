import * as THREE from 'three';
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
  root: THREE.Group;
  lockedGroup: THREE.Group;
  activeGroup: THREE.Group;
  animatedPart: THREE.Object3D;
  beaconMat: THREE.MeshStandardMaterial;
  baseAnimY: number;
  gauge: MachineGauge | null;
}

export class FacilitiesManager {
  public readonly group = new THREE.Group();
  private readonly toolHub: ToolHubManager;
  private readonly machines = new Map<MachineId, MachineRig>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];
  private scalePanPivot: THREE.Object3D | null = null;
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

    // 5 Tier 2 Value-Add Machines with floating world-space gauges
    for (const id of MACHINE_IDS) {
      this.buildMachinePad(id, textures);
    }

    // Tier 2.5 Pos Pekerja / Bot preview pad
    this.buildPosBotPreview(textures);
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

    // Concrete / plank platform
    const baseGeo = this.trackGeo(new THREE.BoxGeometry(4.8, 0.24, 3.6));
    const baseMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.88 }),
    );
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(0, 0.12, -0.4);
    base.receiveShadow = true;
    base.castShadow = true;
    root.add(base);

    // Corrugated metal back wall & counter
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

    // 4 canopy support poles as a single InstancedMesh (1 draw call)
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6));
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 }),
    );
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, 4);
    const poleCoords: Array<[number, number, number]> = [
      [-2.1, 1.35, -1.7],
      [2.1, 1.35, -1.7],
      [-2.1, 1.2, 1.3],
      [2.1, 1.2, 1.3],
    ];
    for (let i = 0; i < poleCoords.length; i++) {
      _dummy.position.set(poleCoords[i][0], poleCoords[i][1], poleCoords[i][2]);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      poles.setMatrixAt(i, _dummy.matrix);
    }
    poles.castShadow = true;
    root.add(poles);

    // Hanging scale ("timbangan") with vibrant red dial & swaying pan
    const scalePivot = new THREE.Group();
    scalePivot.position.set(0.9, 2.35, 0.75);
    const dialGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 14));
    dialGeo.rotateX(Math.PI / 2);
    const dialMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.35, metalness: 0.4 }),
    );
    const dial = new THREE.Mesh(dialGeo, dialMat);
    dial.position.y = -0.35;
    scalePivot.add(dial);

    const panGeo = this.trackGeo(new THREE.CylinderGeometry(0.45, 0.36, 0.12, 12));
    const panMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.3, metalness: 0.75 }),
    );
    const pan = new THREE.Mesh(panGeo, panMat);
    pan.position.y = -1.05;
    scalePivot.add(pan);

    root.add(scalePivot);
    this.scalePanPivot = scalePivot;

    this.group.add(root);
  }

  private buildWarungP3K(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.warung_p3k;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_warung_p3k';

    // 1. Warm wooden warung structure: deck, counter, back wall, 4 posts, and front bench (1 InstancedMesh)
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.84 }),
    );
    const woodParts: Array<[number, number, number, number, number, number, string]> = [
      // [px, py, pz, sx, sy, sz, colorHex]
      [0, 0.1, 0.15, 4.6, 0.2, 3.4, '#a8a29e'], // Concrete/timber floor deck
      [0, 1.32, 1.55, 4.2, 2.25, 0.18, '#b08968'], // Warm wood back wall
      [-0.45, 0.62, 0.35, 3.1, 0.92, 0.72, '#92400e'], // Serving counter base
      [-0.45, 1.12, 0.35, 3.28, 0.1, 0.88, '#d4a373'], // Counter tabletop
      // 4 wooden canopy posts
      [-2.05, 1.4, -1.25, 0.16, 2.6, 0.16, '#78350f'],
      [2.05, 1.4, -1.25, 0.16, 2.6, 0.16, '#78350f'],
      [-2.05, 1.32, 1.55, 0.16, 2.45, 0.16, '#78350f'],
      [2.05, 1.32, 1.55, 0.16, 2.45, 0.16, '#78350f'],
      // Wooden resting bench in front of counter
      [-0.45, 0.48, -0.78, 2.5, 0.1, 0.44, '#b45309'],
      [-1.45, 0.24, -0.78, 0.14, 0.44, 0.38, '#78350f'],
      [0.55, 0.24, -0.78, 0.14, 0.44, 0.38, '#78350f'],
    ];
    const woodInst = new THREE.InstancedMesh(unitBox, woodMat, woodParts.length);
    for (let i = 0; i < woodParts.length; i++) {
      const [px, py, pz, sx, sy, sz, hex] = woodParts[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      woodInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      woodInst.setColorAt(i, _tmpCol);
    }
    woodInst.castShadow = true;
    woodInst.receiveShadow = true;
    woodInst.instanceMatrix.needsUpdate = true;
    if (woodInst.instanceColor) woodInst.instanceColor.needsUpdate = true;
    root.add(woodInst);

    // 2. Striped tropical warung awning roof (CanvasTexture + corrugated bump)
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
      // Coffee thermos (tall stainless/red flask)
      [-1.45, 1.44, 0.38, 0.22, 0.54, 0.22, '#ef4444'],
      [-1.45, 1.74, 0.38, 0.16, 0.1, 0.16, '#cbd5e1'],
      // Es Teh & Kopi cups
      [-0.85, 1.29, 0.26, 0.15, 0.24, 0.15, '#f59e0b'],
      [-0.5, 1.29, 0.32, 0.15, 0.24, 0.15, '#78350f'],
      [-0.12, 1.29, 0.24, 0.15, 0.24, 0.15, '#22c55e'],
      // Jamu bottle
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

    // 4. Crisp white Kotak P3K with vibrant red cross (+) on counter & back wall (1 InstancedMesh)
    const p3kMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.1 }),
    );
    const p3kParts: Array<[number, number, number, number, number, number, string]> = [
      // Wall-mounted P3K cabinet
      [1.35, 1.62, 1.36, 0.78, 0.64, 0.26, '#f8fafc'],
      [1.35, 1.62, 1.22, 0.42, 0.12, 0.04, '#ef4444'], // Red cross horizontal bar
      [1.35, 1.62, 1.22, 0.12, 0.42, 0.04, '#ef4444'], // Red cross vertical bar
      // Countertop P3K kit box
      [0.82, 1.33, 0.36, 0.46, 0.32, 0.32, '#f8fafc'],
      [0.82, 1.33, 0.19, 0.24, 0.07, 0.03, '#ef4444'],
      [0.82, 1.33, 0.19, 0.07, 0.24, 0.03, '#ef4444'],
    ];
    const p3kInst = new THREE.InstancedMesh(unitBox, p3kMat, p3kParts.length);
    for (let i = 0; i < p3kParts.length; i++) {
      const [px, py, pz, sx, sy, sz, hex] = p3kParts[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      p3kInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      p3kInst.setColorAt(i, _tmpCol);
    }
    p3kInst.castShadow = true;
    p3kInst.instanceMatrix.needsUpdate = true;
    if (p3kInst.instanceColor) p3kInst.instanceColor.needsUpdate = true;
    root.add(p3kInst);

    // 5. Diegetic CanvasTexture signboard ("WARUNG KOPI & POS P3K") facing -Z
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

    // Rounded dark card background
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 12);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Header: Machine short name + Lv.X (+ mode for composter)
    const label =
      id === 'composter' && composterMode
        ? `${composterMode === 'maggot' ? 'MAGGOT' : 'KOMPOS'} · LV.${level}`
        : `${MACHINE_SHORT_LABEL[id]} · LV.${level}`;
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 16, 26);

    // Queue counter on top right
    ctx.fillStyle = queueLen >= hopperCap && hopperCap > 0 ? '#f87171' : '#e2e8f0';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`${queueLen}/${hopperCap}`, w - 16, 26);

    // Progress bar track
    const barX = 16;
    const barY = 44;
    const barW = w - 32;
    const barH = 14;
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 6);
    ctx.fill();

    // Progress bar fill
    if (queueLen > 0) {
      const fillW = Math.max(8, barW * Math.max(0, Math.min(1, progressRatio)));
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.roundRect(barX, barY, fillW, barH, 6);
      ctx.fill();
    }

    // Hopper pips along bottom row (up to 12 pips)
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

  private buildMachinePad(id: MachineId, textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES[id];
    const def = MACHINE_DEFS[id];
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = `pad_${id}`;

    // ---- LOCKED GROUP (level === 0) ----
    const lockedGroup = new THREE.Group();
    const holoGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 1.3, 2.2));
    const holoMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: def.accentHex,
        transparent: true,
        opacity: 0.22,
        roughness: 0.4,
      }),
    );
    const holo = new THREE.Mesh(holoGeo, holoMat);
    holo.position.y = 0.68;
    lockedGroup.add(holo);

    const signGeo = this.trackGeo(new THREE.BoxGeometry(1.4, 0.7, 0.14));
    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: textures.hazardStripeAlbedo, roughness: 0.6 }),
    );
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, 1.45, 0);
    sign.castShadow = true;
    lockedGroup.add(sign);
    root.add(lockedGroup);

    // ---- ACTIVE GROUP (level >= 1) ----
    const activeGroup = new THREE.Group();
    activeGroup.visible = false;

    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: def.accentHex, roughness: 0.35, metalness: 0.35 }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.38, metalness: 0.72 }),
    );
    const hazardMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: textures.hazardStripeAlbedo, roughness: 0.65 }),
    );
    const beaconMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: def.accentHex,
        emissive: def.accentHex,
        emissiveIntensity: 0.15,
        roughness: 0.2,
      }),
    );

    // Concrete machine plinth
    const plinthGeo = this.trackGeo(new THREE.BoxGeometry(3.0, 0.22, 2.6));
    const plinth = new THREE.Mesh(plinthGeo, hazardMat);
    plinth.position.y = 0.11;
    plinth.receiveShadow = true;
    activeGroup.add(plinth);

    let animatedPart: THREE.Object3D;
    let baseAnimY = 1.2;

    if (id === 'washer') {
      const bodyGeo = this.trackGeo(new THREE.BoxGeometry(2.3, 1.9, 1.9));
      const body = new THREE.Mesh(bodyGeo, accentMat);
      body.position.set(0, 1.15, -0.1);
      body.castShadow = true;
      activeGroup.add(body);

      const drumGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.45, 14));
      drumGeo.rotateX(Math.PI / 2);
      const drum = new THREE.Mesh(drumGeo, steelMat);
      drum.position.set(0, 1.15, 0.85);
      activeGroup.add(drum);
      animatedPart = drum;
      baseAnimY = 1.15;
    } else if (id === 'composter') {
      const cradleGeo = this.trackGeo(new THREE.BoxGeometry(2.4, 0.9, 1.6));
      const cradle = new THREE.Mesh(cradleGeo, steelMat);
      cradle.position.set(0, 0.65, 0);
      cradle.castShadow = true;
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
      const frameGeo = this.trackGeo(new THREE.BoxGeometry(2.5, 2.3, 2.0));
      const frame = new THREE.Mesh(frameGeo, accentMat);
      frame.position.set(0, 1.35, -0.15);
      frame.castShadow = true;
      activeGroup.add(frame);

      const ramGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 0.75, 1.4));
      const ram = new THREE.Mesh(ramGeo, steelMat);
      ram.position.set(0, 1.55, 0.35);
      ram.castShadow = true;
      activeGroup.add(ram);
      animatedPart = ram;
      baseAnimY = 1.55;
    } else if (id === 'thrift') {
      const awningGeo = this.trackGeo(new THREE.BoxGeometry(2.8, 0.24, 2.2));
      const awning = new THREE.Mesh(awningGeo, accentMat);
      awning.position.set(0, 2.35, 0);
      awning.rotation.x = 0.14;
      awning.castShadow = true;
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
      const pressGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 2.4, 2.1));
      const press = new THREE.Mesh(pressGeo, accentMat);
      press.position.set(0, 1.4, -0.1);
      press.castShadow = true;
      activeGroup.add(press);

      const platenGeo = this.trackGeo(new THREE.CylinderGeometry(0.65, 0.65, 0.55, 12));
      const platen = new THREE.Mesh(platenGeo, steelMat);
      platen.position.set(0, 1.55, 0.45);
      platen.castShadow = true;
      activeGroup.add(platen);
      animatedPart = platen;
      baseAnimY = 1.55;
    }

    // Activity beacon on top
    const beaconGeo = this.trackGeo(new THREE.SphereGeometry(0.22, 8, 8));
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 2.75, 0);
    activeGroup.add(beacon);

    // Diegetic world-space progress & hopper gauge mounted above unlocked machine
    const gauge = this.createMachineGauge(id);
    if (gauge) {
      activeGroup.add(gauge.sprite);
    }

    root.add(activeGroup);
    this.group.add(root);

    this.machines.set(id, {
      id,
      root,
      lockedGroup,
      activeGroup,
      animatedPart,
      beaconMat,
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

    // Stylized locked bot-head signpost
    const botHeadGeo = this.trackGeo(new THREE.BoxGeometry(0.95, 0.75, 0.75));
    const botMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.4, metalness: 0.65 }),
    );
    const botHead = new THREE.Mesh(botHeadGeo, botMat);
    botHead.position.set(0, 1.35, 0);
    botHead.castShadow = true;
    root.add(botHead);

    const visorGeo = this.trackGeo(new THREE.BoxGeometry(0.7, 0.22, 0.1));
    const visorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.7,
        roughness: 0.2,
      }),
    );
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0, 1.38, 0.36);
    root.add(visor);

    this.group.add(root);
  }

  /**
   * Synchronizes Tempat Singgah, locked/unlocked machine visuals, live world-space gauges,
   * and processing animations (zero per-frame heap allocations).
   */
  public syncFacilities(state: GameState, dt: number): void {
    this.elapsed += dt;

    if (this.scalePanPivot) {
      this.scalePanPivot.rotation.z = Math.sin(this.elapsed * 2.1) * 0.07;
    }

    // Sync Tempat Singgah / Pos Alat physical racks & signboards
    this.toolHub.sync(state);

    for (let i = 0; i < MACHINE_IDS.length; i++) {
      const id = MACHINE_IDS[i];
      const rig = this.machines.get(id);
      if (!rig) continue;

      const mState = state.machines[id];
      const unlocked = mState && mState.level > 0;
      rig.lockedGroup.visible = !unlocked;
      rig.activeGroup.visible = unlocked;

      if (!unlocked) {
        continue;
      }

      const queueLen = mState.queue.length;
      const busy = queueLen > 0;
      const speed = busy ? 4.5 + mState.level * 0.7 : 0.7;

      rig.beaconMat.emissiveIntensity = busy
        ? 0.9 + Math.sin(this.elapsed * 8.0) * 0.5
        : 0.18;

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

      // Update diegetic world-space gauge (throttled to ~5% progress buckets so canvas rarely redraws)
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
