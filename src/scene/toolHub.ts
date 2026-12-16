import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD_ZONES, type GameState, type ToolRackId } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

const LOCKED_COLOR = new THREE.Color('#64748b');
const _tmpCol = new THREE.Color();
const _dummy = new THREE.Object3D();

const ATLAS_SLOT_W = 384;
const ATLAS_SLOT_H = 108;
const ATLAS_SLOTS = 6; // 0..3 = 4 racks, 4 = book podium, 5 = main overhead fascia banner

interface SignboardSlot {
  id: ToolRackId;
  slotIndex: number;
  lastSignature: string;
}

interface BoxPropSlot {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotY: number;
  unlockedColor: string;
  getLevel: (s: GameState) => number;
}

interface CylPropSlot {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rx: number;
  ry: number;
  rz: number;
  unlockedColor: string;
  getLevel: (s: GameState) => number;
}

/**
 * Tempat Singgah / Pos Alat — Physical Diegetic Upgrade Hub dynamically aligned to
 * WORLD_ZONES.rack_bags, rack_ppe, rack_tools, rack_carts & book_podium.
 * Total draw calls: 5 (1 batched shelter+lectern InstancedMesh, 1 corrugated roof,
 * 2 gear display InstancedMeshes, 1 unified 5-signboard atlas mesh!).
 */
export class ToolHubManager {
  public readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly texturesToDispose: THREE.Texture[] = [];

  private readonly propBoxMesh: THREE.InstancedMesh;
  private readonly propCylMesh: THREE.InstancedMesh;
  private readonly boxSlots: BoxPropSlot[];
  private readonly cylSlots: CylPropSlot[];
  private readonly signboards: SignboardSlot[] = [];

  private readonly atlasCanvas: HTMLCanvasElement;
  private readonly atlasCtx: CanvasRenderingContext2D | null;
  private readonly atlasTexture: THREE.CanvasTexture;

  private lastGearSignature = '';

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TempatSinggahPosAlat';

    // 1. Batched shelter structure + book podium lectern & journal (2 draw calls: boxes + corrugated roof)
    this.buildShelterAndPodium(textures);

    // 2. Define physical display props dynamically aligned across the 4 bays
    const bX = WORLD_ZONES.rack_bags.x;
    const pX = WORLD_ZONES.rack_ppe.x;
    const tX = WORLD_ZONES.rack_tools.x;
    const cX = WORLD_ZONES.rack_carts.x;
    const baseZ = WORLD_ZONES.rack_bags.z;

    this.boxSlots = [
      // rack_bags: 4 hanging group sacks/buckets/crates
      {
        x: bX - 0.95,
        y: 1.38,
        z: baseZ + 0.9,
        sx: 0.44,
        sy: 0.62,
        sz: 0.34,
        rotY: 0,
        unlockedColor: '#38bdf8',
        getLevel: (s) => s.bags.bag_plastic,
      },
      {
        x: bX - 0.32,
        y: 1.38,
        z: baseZ + 0.9,
        sx: 0.44,
        sy: 0.62,
        sz: 0.34,
        rotY: 0,
        unlockedColor: '#d4a373',
        getLevel: (s) => s.bags.bag_paper_textile,
      },
      {
        x: bX + 0.32,
        y: 1.38,
        z: baseZ + 0.9,
        sx: 0.44,
        sy: 0.56,
        sz: 0.38,
        rotY: 0,
        unlockedColor: '#52b788',
        getLevel: (s) => s.bags.bag_organic,
      },
      {
        x: bX + 0.95,
        y: 1.38,
        z: baseZ + 0.9,
        sx: 0.46,
        sy: 0.52,
        sz: 0.4,
        rotY: 0,
        unlockedColor: '#e63946',
        getLevel: (s) => s.bags.bag_metal_glass,
      },

      // rack_ppe: Pegboard displaying Rubber Gloves, Cut-Proof Gloves, Safety Boots, Pro PPE Suit
      {
        x: pX - 0.9,
        y: 1.5,
        z: baseZ + 1.05,
        sx: 0.34,
        sy: 0.4,
        sz: 0.16,
        rotY: 0,
        unlockedColor: '#38bdf8',
        getLevel: (s) => s.tools.rubber_gloves,
      },
      {
        x: pX - 0.3,
        y: 1.5,
        z: baseZ + 1.05,
        sx: 0.34,
        sy: 0.4,
        sz: 0.16,
        rotY: 0,
        unlockedColor: '#f97316',
        getLevel: (s) => s.tools.cutproof_gloves,
      },
      {
        x: pX + 0.3,
        y: 1.28,
        z: baseZ + 1.0,
        sx: 0.36,
        sy: 0.42,
        sz: 0.32,
        rotY: 0,
        unlockedColor: '#eab308',
        getLevel: (s) => s.tools.safety_boots,
      },
      {
        x: pX + 0.92,
        y: 1.46,
        z: baseZ + 1.02,
        sx: 0.52,
        sy: 0.72,
        sz: 0.24,
        rotY: 0,
        unlockedColor: '#22c55e',
        getLevel: (s) => s.tools.apd_full,
      },

      // rack_carts: Parking bay displaying Push Handcart & Motorized Waste Cart
      {
        x: cX - 0.75,
        y: 0.72,
        z: baseZ + 0.35,
        sx: 0.95,
        sy: 0.54,
        sz: 1.15,
        rotY: 0.08,
        unlockedColor: '#0ea5e9',
        getLevel: (s) => s.tools.handcart,
      },
      {
        x: cX + 0.78,
        y: 0.82,
        z: baseZ + 0.35,
        sx: 1.18,
        sy: 0.68,
        sz: 1.42,
        rotY: -0.06,
        unlockedColor: '#f97316',
        getLevel: (s) => s.tools.motor_cart,
      },
    ];

    this.cylSlots = [
      // rack_tools: Workbench displaying Sorting Hook & Hand Magnet
      {
        x: tX - 0.52,
        y: 1.12,
        z: baseZ + 0.72,
        sx: 0.08,
        sy: 1.05,
        sz: 0.08,
        rx: 0,
        ry: 0.2,
        rz: Math.PI / 2 - 0.25,
        unlockedColor: '#cbd5e1',
        getLevel: (s) => s.tools.sorting_hook,
      },
      {
        x: tX + 0.48,
        y: 1.12,
        z: baseZ + 0.72,
        sx: 0.26,
        sy: 0.14,
        sz: 0.26,
        rx: Math.PI / 2,
        ry: 0,
        rz: 0,
        unlockedColor: '#ef4444',
        getLevel: (s) => s.tools.hand_magnet,
      },
      // Cart wheels in rack_carts
      {
        x: cX - 0.75,
        y: 0.42,
        z: baseZ + 0.35,
        sx: 0.28,
        sy: 1.1,
        sz: 0.28,
        rx: 0,
        ry: 0.08,
        rz: Math.PI / 2,
        unlockedColor: '#1e293b',
        getLevel: (s) => s.tools.handcart,
      },
      {
        x: cX + 0.78,
        y: 0.45,
        z: baseZ + 0.35,
        sx: 0.32,
        sy: 1.32,
        sz: 0.32,
        rx: 0,
        ry: -0.06,
        rz: Math.PI / 2,
        unlockedColor: '#1e293b',
        getLevel: (s) => s.tools.motor_cart,
      },
    ];

    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const boxMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.55,
        metalness: 0.12,
        side: THREE.FrontSide,
      }),
    );
    this.propBoxMesh = new THREE.InstancedMesh(boxGeo, boxMat, this.boxSlots.length);
    this.propBoxMesh.castShadow = true;
    this.group.add(this.propBoxMesh);

    const cylGeo = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    const cylMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.4,
        metalness: 0.55,
        side: THREE.FrontSide,
      }),
    );
    this.propCylMesh = new THREE.InstancedMesh(cylGeo, cylMat, this.cylSlots.length);
    this.propCylMesh.castShadow = true;
    this.group.add(this.propCylMesh);

    // 3. Unified 5-slot Signboard Atlas (4 racks + Buku Sampah podium = 1 draw call!)
    this.atlasCanvas = document.createElement('canvas');
    this.atlasCanvas.width = ATLAS_SLOT_W * ATLAS_SLOTS;
    this.atlasCanvas.height = ATLAS_SLOT_H;
    this.atlasCtx = this.atlasCanvas.getContext('2d');
    this.atlasTexture = new THREE.CanvasTexture(this.atlasCanvas);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.texturesToDispose.push(this.atlasTexture);

    this.buildSignboardAtlasMesh();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildShelterAndPodium(textures: ProceduralTextureSet): void {
    const minRackX = WORLD_ZONES.rack_bags.x;
    const maxRackX = WORLD_ZONES.rack_carts.x;
    const centerX = (minRackX + maxRackX) * 0.5;
    const shelterWidth = maxRackX - minRackX + 3.8;
    const baseZ = WORLD_ZONES.rack_bags.z;
    const leftEdgeX = minRackX - 1.75;
    const rightEdgeX = maxRackX + 1.85;
    const postSpan = rightEdgeX - leftEdgeX;

    // 2× tall pitched corrugated-tin tropical roof (~5.95m high, open front facing North -Z, back wall South +Z)
    const roofGeo = this.trackGeo(new THREE.BoxGeometry(shelterWidth + 0.8, 0.18, 4.6));
    const roofMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedAlbedo,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.14,
        color: '#d97706',
        roughness: 0.58,
        metalness: 0.35,
        side: THREE.FrontSide,
      }),
    );
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(centerX, 5.95, baseZ + 0.55);
    roof.rotation.x = -0.14;
    roof.castShadow = true;
    this.group.add(roof);

    // Batch deck + 2× tall back wall + 10 tall posts + shelves/fascia + book podium lectern + open journal
    // into 1 single InstancedMesh with instanceColor (1 draw call!)
    const bookX = WORLD_ZONES.book_podium.x;
    const bookZ = WORLD_ZONES.book_podium.z;

    // [px, py, pz, sx, sy, sz, rx, rz, colorHex]
    const pieces: Array<[number, number, number, number, number, number, number, number, string]> = [
      // Concrete/timber deck
      [centerX, 0.12, baseZ + 0.55, shelterWidth, 0.24, 3.8, 0, 0, '#a8a29e'],
      // 2× tall solid back bamboo/wood wall on South (+Z) facing outward
      [centerX, 2.68, baseZ + 1.85, shelterWidth - 0.4, 4.92, 0.22, 0, 0, '#b08968'],
      // Hanging rail for rack_bags
      [WORLD_ZONES.rack_bags.x, 1.82, baseZ + 0.9, 2.7, 0.1, 0.12, 0, 0, '#78350f'],
      // Pegboard shelf for rack_ppe
      [WORLD_ZONES.rack_ppe.x, 0.95, baseZ + 1.0, 2.6, 0.12, 0.55, 0, 0, '#78350f'],
      // Workbench top for rack_tools
      [WORLD_ZONES.rack_tools.x, 0.96, baseZ + 0.72, 2.6, 0.14, 0.95, 0, 0, '#78350f'],
      // Upper front fascia trim beam (2× height)
      [centerX, 5.62, baseZ - 1.0, shelterWidth - 0.2, 0.26, 0.24, 0, 0, '#78350f'],
      // Fascia signboard backing board
      [centerX, 4.92, baseZ - 1.04, 9.6, 1.56, 0.14, 0, 0, '#0f172a'],

      // Book Podium Lectern (WORLD_ZONES.book_podium)
      [bookX, 0.08, bookZ, 0.95, 0.16, 0.82, 0, 0, '#92400e'],
      [bookX, 0.62, bookZ + 0.05, 0.24, 1.02, 0.24, 0, 0, '#92400e'],
      [bookX, 1.15, bookZ, 0.98, 0.08, 0.68, -0.34, 0, '#92400e'],
      [bookX, 1.07, bookZ - 0.3, 0.98, 0.08, 0.06, -0.34, 0, '#92400e'],
      // Open Buku Catatan Lapangan + 5 colored Waste Group tabs
      [bookX, 1.2, bookZ + 0.02, 0.78, 0.04, 0.52, -0.34, 0, '#7c2d12'],
      [bookX - 0.17, 1.24, bookZ + 0.01, 0.34, 0.035, 0.46, -0.34, 0.08, '#fef3c7'],
      [bookX + 0.17, 1.24, bookZ + 0.01, 0.34, 0.035, 0.46, -0.34, -0.08, '#fffbeb'],
      [bookX + 0.37, 1.29, bookZ + 0.16, 0.07, 0.02, 0.06, -0.34, -0.08, '#52b788'],
      [bookX + 0.37, 1.26, bookZ + 0.08, 0.07, 0.02, 0.06, -0.34, -0.08, '#d4a373'],
      [bookX + 0.37, 1.24, bookZ, 0.07, 0.02, 0.06, -0.34, -0.08, '#38bdf8'],
      [bookX + 0.37, 1.21, bookZ - 0.08, 0.07, 0.02, 0.06, -0.34, -0.08, '#e63946'],
      [bookX + 0.37, 1.18, bookZ - 0.16, 0.07, 0.02, 0.06, -0.34, -0.08, '#a855f7'],
    ];

    // 5 tall front posts + 5 tall back posts (2× height) evenly aligned across the 4 bays
    for (let i = 0; i < 5; i++) {
      const px = leftEdgeX + (i / 4) * postSpan;
      pieces.push([px, 2.95, baseZ - 1.0, 0.22, 5.7, 0.22, 0, 0, '#78350f']);
      pieces.push([px, 2.7, baseZ + 1.85, 0.22, 5.2, 0.22, 0, 0, '#78350f']);
    }

    const boxGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const boxMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.85,
        side: THREE.FrontSide,
      }),
    );
    const inst = new THREE.InstancedMesh(boxGeo, boxMat, pieces.length);
    for (let i = 0; i < pieces.length; i++) {
      const [px, py, pz, sx, sy, sz, rx, rz, hex] = pieces[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(rx, 0, rz);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      inst.setColorAt(i, _tmpCol);
    }
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  private buildSignboardAtlasMesh(): void {
    const rackIds: ToolRackId[] = ['rack_bags', 'rack_ppe', 'rack_tools', 'rack_carts'];
    const baseZ = WORLD_ZONES.rack_bags.z;
    const quads: THREE.BufferGeometry[] = [];

    const makeAtlasQuad = (
      slotIdx: number,
      width: number,
      height: number,
      px: number,
      py: number,
      pz: number,
    ): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(width, height).toNonIndexed();
      const uvAttr = g.getAttribute('uv');
      const uMin = slotIdx / ATLAS_SLOTS;
      const uMax = (slotIdx + 1) / ATLAS_SLOTS;
      for (let i = 0; i < uvAttr.count; i++) {
        const u = uvAttr.getX(i);
        uvAttr.setX(i, uMin + u * (uMax - uMin));
      }
      g.rotateY(Math.PI); // Face -Z toward approaching player
      g.translate(px, py, pz);
      return g;
    };

    for (let i = 0; i < rackIds.length; i++) {
      const id = rackIds[i];
      const zone = WORLD_ZONES[id];
      quads.push(makeAtlasQuad(i, 3.1, 0.88, zone.x, 3.65, baseZ + 1.7));
      this.signboards.push({ id, slotIndex: i, lastSignature: '' });
    }

    // Slot 4: Buku Sampah podium signboard
    const bookZone = WORLD_ZONES.book_podium;
    quads.push(makeAtlasQuad(4, 1.95, 0.56, bookZone.x, 2.32, bookZone.z + 0.32));
    this.drawAtlasSlot(4, 'BUKU SAMPAH [F]', 'CATATAN 11 TAG & 23 ITEM', '#f59e0b');

    // Slot 5: Main 2× tall overhead fascia signboard facing North (-Z) toward Central Haul Road & ZONA 1
    const centerX = (WORLD_ZONES.rack_bags.x + WORLD_ZONES.rack_carts.x) * 0.5;
    quads.push(makeAtlasQuad(5, 9.2, 1.42, centerX, 4.92, baseZ - 1.13));
    this.drawAtlasSlot(
      5,
      'TEMPAT SINGGAH · POS ALAT',
      'UPGRADE TAS · APD · ALAT SORTIR · GEROBAK',
      '#f97316',
    );

    const merged = mergeGeometries(quads, false);
    for (let i = 0; i < quads.length; i++) {
      quads[i].dispose();
    }
    if (!merged) {
      throw new Error('Failed to merge ToolHub signboard atlas geometry');
    }
    this.trackGeo(merged);

    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: this.atlasTexture, side: THREE.DoubleSide }),
    );
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'ToolHubSignboardAtlas';
    this.group.add(mesh);
  }

  private drawAtlasSlot(
    slotIdx: number,
    title: string,
    subtitle: string,
    accentHex: string,
  ): void {
    const ctx = this.atlasCtx;
    if (!ctx) return;

    const ox = slotIdx * ATLAS_SLOT_W;
    ctx.clearRect(ox, 0, ATLAS_SLOT_W, ATLAS_SLOT_H);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(ox, 0, ATLAS_SLOT_W, ATLAS_SLOT_H);
    ctx.fillStyle = accentHex;
    ctx.fillRect(ox, 0, ATLAS_SLOT_W, 14);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 6;
    ctx.strokeRect(ox + 3, 3, ATLAS_SLOT_W - 6, ATLAS_SLOT_H - 6);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, ox + ATLAS_SLOT_W / 2, 46);

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(subtitle, ox + ATLAS_SLOT_W / 2, 82);

    this.atlasTexture.needsUpdate = true;
  }

  /**
   * Synchronizes locked/unlocked display props and diegetic signboards.
   * Only mutates GPU buffers or CanvasTexture when bag/tool levels actually change!
   */
  public sync(state: GameState): void {
    const sig = `${state.bags.bag_plastic},${state.bags.bag_paper_textile},${state.bags.bag_organic},${state.bags.bag_metal_glass}|${state.tools.rubber_gloves},${state.tools.cutproof_gloves},${state.tools.safety_boots},${state.tools.apd_full},${state.tools.sorting_hook},${state.tools.hand_magnet},${state.tools.handcart},${state.tools.motor_cart}`;
    if (sig === this.lastGearSignature) {
      return;
    }
    this.lastGearSignature = sig;

    for (let i = 0; i < this.boxSlots.length; i++) {
      const slot = this.boxSlots[i];
      const lvl = slot.getLevel(state);
      const unlocked = lvl > 0;
      const scaleBoost = unlocked ? 1 + Math.min(0.24, (lvl - 1) * 0.05) : 0.88;

      _dummy.position.set(slot.x, slot.y, slot.z);
      _dummy.rotation.set(0, slot.rotY, 0);
      _dummy.scale.set(slot.sx * scaleBoost, slot.sy * scaleBoost, slot.sz * scaleBoost);
      _dummy.updateMatrix();
      this.propBoxMesh.setMatrixAt(i, _dummy.matrix);

      _tmpCol.copy(unlocked ? _tmpCol.set(slot.unlockedColor) : LOCKED_COLOR);
      this.propBoxMesh.setColorAt(i, _tmpCol);
    }
    this.propBoxMesh.instanceMatrix.needsUpdate = true;
    if (this.propBoxMesh.instanceColor) {
      this.propBoxMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < this.cylSlots.length; i++) {
      const slot = this.cylSlots[i];
      const lvl = slot.getLevel(state);
      const unlocked = lvl > 0;
      const scaleBoost = unlocked ? 1 + Math.min(0.18, (lvl - 1) * 0.06) : 0.9;

      _dummy.position.set(slot.x, slot.y, slot.z);
      _dummy.rotation.set(slot.rx, slot.ry, slot.rz);
      _dummy.scale.set(slot.sx * scaleBoost, slot.sy * scaleBoost, slot.sz * scaleBoost);
      _dummy.updateMatrix();
      this.propCylMesh.setMatrixAt(i, _dummy.matrix);

      _tmpCol.copy(unlocked ? _tmpCol.set(slot.unlockedColor) : LOCKED_COLOR);
      this.propCylMesh.setColorAt(i, _tmpCol);
    }
    this.propCylMesh.instanceMatrix.needsUpdate = true;
    if (this.propCylMesh.instanceColor) {
      this.propCylMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < this.signboards.length; i++) {
      const sb = this.signboards[i];
      if (sb.id === 'rack_bags') {
        const unlockedBags =
          (state.bags.bag_plastic > 0 ? 1 : 0) +
          (state.bags.bag_paper_textile > 0 ? 1 : 0) +
          (state.bags.bag_organic > 0 ? 1 : 0) +
          (state.bags.bag_metal_glass > 0 ? 1 : 0);
        const totalLvl =
          state.bags.bag_plastic +
          state.bags.bag_paper_textile +
          state.bags.bag_organic +
          state.bags.bag_metal_glass;
        const sub = `${unlockedBags}/4 AKTIF · TOTAL LV.${totalLvl}`;
        if (sub !== sb.lastSignature) {
          sb.lastSignature = sub;
          this.drawAtlasSlot(sb.slotIndex, 'RAK 5 TAS', sub, '#38bdf8');
        }
      } else if (sb.id === 'rack_ppe') {
        const count =
          (state.tools.rubber_gloves > 0 ? 1 : 0) +
          (state.tools.cutproof_gloves > 0 ? 1 : 0) +
          (state.tools.safety_boots > 0 ? 1 : 0) +
          (state.tools.apd_full > 0 ? 1 : 0);
        const sub = `${count}/4 APD TERPASANG`;
        if (sub !== sb.lastSignature) {
          sb.lastSignature = sub;
          this.drawAtlasSlot(sb.slotIndex, 'RAK APD', sub, '#22c55e');
        }
      } else if (sb.id === 'rack_tools') {
        const sub = `KAIT LV.${state.tools.sorting_hook} · MAGNET LV.${state.tools.hand_magnet}`;
        if (sub !== sb.lastSignature) {
          sb.lastSignature = sub;
          this.drawAtlasSlot(sb.slotIndex, 'ALAT SORTIR', sub, '#facc15');
        }
      } else {
        const sub =
          state.tools.motor_cart > 0
            ? 'GEROBAK MOTOR (×5)'
            : state.tools.handcart > 0
              ? 'GEROBAK DORONG (×2.5)'
              : 'BELUM ADA GEROBAK';
        if (sub !== sb.lastSignature) {
          sb.lastSignature = sub;
          this.drawAtlasSlot(sb.slotIndex, 'PARKIR GEROBAK', sub, '#f97316');
        }
      }
    }
  }

  public dispose(): void {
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
