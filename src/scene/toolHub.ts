import * as THREE from 'three';
import { WORLD_ZONES, type GameState, type ToolRackId } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

const LOCKED_COLOR = new THREE.Color('#64748b');
const _tmpCol = new THREE.Color();
const _dummy = new THREE.Object3D();

interface SignboardSlot {
  id: ToolRackId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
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
 * Tempat Singgah / Pos Alat — Physical Diegetic Upgrade Hub spanning
 * WORLD_ZONES.rack_bags, rack_ppe, rack_tools, rack_carts.
 * Total draw calls: ~10 (uses InstancedMeshes for posts/shelves & all gear displays).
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

  private lastGearSignature = '';

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'TempatSinggahPosAlat';

    this.buildShelterStructure(textures);

    // Define physical display props across the 4 bays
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
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.12 }),
    );
    this.propBoxMesh = new THREE.InstancedMesh(boxGeo, boxMat, this.boxSlots.length);
    this.propBoxMesh.castShadow = true;
    this.group.add(this.propBoxMesh);

    const cylGeo = this.trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 1, 10));
    const cylMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.55 }),
    );
    this.propCylMesh = new THREE.InstancedMesh(cylGeo, cylMat, this.cylSlots.length);
    this.propCylMesh.castShadow = true;
    this.group.add(this.propCylMesh);

    this.buildSignboards();
    this.buildBookPodium();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildShelterStructure(textures: ProceduralTextureSet): void {
    const centerX = -0.25;
    const baseZ = WORLD_ZONES.rack_bags.z; // 10.5

    // Wooden/concrete tropical deck
    const deckGeo = this.trackGeo(new THREE.BoxGeometry(14.6, 0.22, 3.7));
    const deckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#a8a29e', roughness: 0.88 }),
    );
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(centerX, 0.11, baseZ + 0.55);
    deck.receiveShadow = true;
    deck.castShadow = true;
    this.group.add(deck);

    // Back bamboo/wood pegboard wall (open-front toward -Z so player approaches cleanly)
    const wallGeo = this.trackGeo(new THREE.BoxGeometry(14.0, 2.35, 0.18));
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#b08968', roughness: 0.85 }),
    );
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(centerX, 1.38, baseZ + 1.85);
    wall.receiveShadow = true;
    wall.castShadow = true;
    this.group.add(wall);

    // Pitched corrugated-tin tropical roof
    const roofGeo = this.trackGeo(new THREE.BoxGeometry(15.2, 0.14, 4.4));
    const roofMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedAlbedo,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.14,
        color: '#d97706', // Warm tropical painted tin roof accent
        roughness: 0.58,
        metalness: 0.35,
      }),
    );
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(centerX, 2.92, baseZ + 0.55);
    roof.rotation.x = -0.14; // Slopes gently down toward the back
    roof.castShadow = true;
    this.group.add(roof);

    // Bamboo/wood support posts + rack beams + workbench table (1 InstancedMesh = 1 draw call!)
    const beamGeo = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const beamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 }),
    );
    const pieces: Array<[number, number, number, number, number, number]> = [
      // 5 front bamboo/wood posts
      [-7.1, 1.5, baseZ - 1.0, 0.16, 2.85, 0.16],
      [-3.75, 1.5, baseZ - 1.0, 0.16, 2.85, 0.16],
      [-0.25, 1.5, baseZ - 1.0, 0.16, 2.85, 0.16],
      [3.25, 1.5, baseZ - 1.0, 0.16, 2.85, 0.16],
      [6.6, 1.5, baseZ - 1.0, 0.16, 2.85, 0.16],
      // 5 back posts
      [-7.1, 1.38, baseZ + 1.85, 0.16, 2.55, 0.16],
      [-3.75, 1.38, baseZ + 1.85, 0.16, 2.55, 0.16],
      [-0.25, 1.38, baseZ + 1.85, 0.16, 2.55, 0.16],
      [3.25, 1.38, baseZ + 1.85, 0.16, 2.55, 0.16],
      [6.6, 1.38, baseZ + 1.85, 0.16, 2.55, 0.16],
      // Hanging rail for rack_bags
      [WORLD_ZONES.rack_bags.x, 1.78, baseZ + 0.9, 2.8, 0.1, 0.12],
      // Pegboard shelf for rack_ppe
      [WORLD_ZONES.rack_ppe.x, 0.95, baseZ + 1.0, 2.7, 0.12, 0.55],
      // Workbench top for rack_tools
      [WORLD_ZONES.rack_tools.x, 0.96, baseZ + 0.72, 2.7, 0.14, 0.95],
      // Front fascia trim beam
      [centerX, 2.74, baseZ - 1.0, 14.2, 0.16, 0.18],
    ];

    const inst = new THREE.InstancedMesh(beamGeo, beamMat, pieces.length);
    for (let i = 0; i < pieces.length; i++) {
      const [px, py, pz, sx, sy, sz] = pieces[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      inst.setMatrixAt(i, _dummy.matrix);
    }
    inst.castShadow = true;
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  private buildSignboards(): void {
    const rackIds: ToolRackId[] = ['rack_bags', 'rack_ppe', 'rack_tools', 'rack_carts'];
    const signGeo = this.trackGeo(new THREE.PlaneGeometry(2.55, 0.68));
    const baseZ = WORLD_ZONES.rack_bags.z;

    for (const id of rackIds) {
      const zone = WORLD_ZONES[id];
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 72;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.texturesToDispose.push(texture);

      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide }),
      );
      const mesh = new THREE.Mesh(signGeo, mat);
      // Face -Z toward the approaching player
      mesh.position.set(zone.x, 2.32, baseZ + 1.73);
      mesh.rotation.y = Math.PI;
      this.group.add(mesh);

      this.signboards.push({
        id,
        canvas,
        ctx,
        texture,
        lastSignature: '',
      });
    }
  }

  private redrawSignboard(
    slot: SignboardSlot,
    title: string,
    subtitle: string,
    accentHex: string,
  ): void {
    const { ctx, canvas, texture } = slot;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Dark slate signboard with vibrant accent top bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, canvas.width, 10);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, canvas.width / 2, 32);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillText(subtitle, canvas.width / 2, 56);

    texture.needsUpdate = true;
  }

  /**
   * Synchronizes locked/unlocked display props and diegetic signboards.
   * Only mutates GPU buffers or CanvasTextures when bag/tool levels actually change!
   */
  public sync(state: GameState): void {
    const sig = `${state.bags.bag_plastic},${state.bags.bag_paper_textile},${state.bags.bag_organic},${state.bags.bag_metal_glass}|${state.tools.rubber_gloves},${state.tools.cutproof_gloves},${state.tools.safety_boots},${state.tools.apd_full},${state.tools.sorting_hook},${state.tools.hand_magnet},${state.tools.handcart},${state.tools.motor_cart}`;
    if (sig === this.lastGearSignature) {
      return;
    }
    this.lastGearSignature = sig;

    // Update box display props (bags, PPE, carts)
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

    // Update cylinder display props (tools, cart wheels)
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

    // Update the 4 diegetic signboards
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
          this.redrawSignboard(sb, 'RAK 5 TAS', sub, '#38bdf8');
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
          this.redrawSignboard(sb, 'RAK APD', sub, '#22c55e');
        }
      } else if (sb.id === 'rack_tools') {
        const sub = `KAIT LV.${state.tools.sorting_hook} · MAGNET LV.${state.tools.hand_magnet}`;
        if (sub !== sb.lastSignature) {
          sb.lastSignature = sub;
          this.redrawSignboard(sb, 'ALAT SORTIR', sub, '#facc15');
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
          this.redrawSignboard(sb, 'PARKIR GEROBAK', sub, '#f97316');
        }
      }
    }
  }

  private buildBookPodium(): void {
    const zone = WORLD_ZONES.book_podium;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_book_podium';

    // Wooden reading lectern (base + column + slanted reading deck batched into 1 InstancedMesh)
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.82 }),
    );
    const lecternParts: Array<[number, number, number, number, number, number, number]> = [
      // [px, py, pz, sx, sy, sz, rotX]
      [0, 0.08, 0, 0.95, 0.16, 0.82, 0], // base plinth
      [0, 0.62, 0.05, 0.24, 1.02, 0.24, 0], // pedestal post
      [0, 1.15, 0.0, 0.98, 0.08, 0.68, -0.34], // slanted lectern top
      [0, 1.07, -0.3, 0.98, 0.08, 0.06, -0.34], // front lip stopper
    ];
    const lecternInst = new THREE.InstancedMesh(unitBox, woodMat, lecternParts.length);
    for (let i = 0; i < lecternParts.length; i++) {
      const [px, py, pz, sx, sy, sz, rx] = lecternParts[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(rx, 0, 0);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      lecternInst.setMatrixAt(i, _dummy.matrix);
    }
    lecternInst.castShadow = true;
    lecternInst.receiveShadow = true;
    lecternInst.instanceMatrix.needsUpdate = true;
    root.add(lecternInst);

    // Open paper-colored Buku Catatan Lapangan + 5 colored group page tabs (1 InstancedMesh!)
    const bookMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 }),
    );
    const bookPieces: Array<[number, number, number, number, number, number, number, number, string]> = [
      // [px, py, pz, sx, sy, sz, rx, rz, colorHex]
      [0, 1.2, 0.02, 0.78, 0.04, 0.52, -0.34, 0, '#7c2d12'], // Leather field journal cover
      [-0.17, 1.24, 0.01, 0.34, 0.035, 0.46, -0.34, 0.08, '#fef3c7'], // Left cream page
      [0.17, 1.24, 0.01, 0.34, 0.035, 0.46, -0.34, -0.08, '#fffbeb'], // Right cream page
      // 5 colored Waste Group tabs along right edge (A Organic, B Paper, C Plastic, D Metal, E B3)
      [0.37, 1.29, 0.16, 0.07, 0.02, 0.06, -0.34, -0.08, '#52b788'],
      [0.37, 1.26, 0.08, 0.07, 0.02, 0.06, -0.34, -0.08, '#d4a373'],
      [0.37, 1.24, 0.0, 0.07, 0.02, 0.06, -0.34, -0.08, '#38bdf8'],
      [0.37, 1.21, -0.08, 0.07, 0.02, 0.06, -0.34, -0.08, '#e63946'],
      [0.37, 1.18, -0.16, 0.07, 0.02, 0.06, -0.34, -0.08, '#a855f7'],
    ];
    const bookInst = new THREE.InstancedMesh(unitBox, bookMat, bookPieces.length);
    for (let i = 0; i < bookPieces.length; i++) {
      const [px, py, pz, sx, sy, sz, rx, rz, hex] = bookPieces[i];
      _dummy.position.set(px, py, pz);
      _dummy.rotation.set(rx, 0, rz);
      _dummy.scale.set(sx, sy, sz);
      _dummy.updateMatrix();
      bookInst.setMatrixAt(i, _dummy.matrix);
      _tmpCol.set(hex);
      bookInst.setColorAt(i, _tmpCol);
    }
    bookInst.castShadow = true;
    bookInst.instanceMatrix.needsUpdate = true;
    if (bookInst.instanceColor) {
      bookInst.instanceColor.needsUpdate = true;
    }
    root.add(bookInst);

    // Diegetic CanvasTexture signboard ("BUKU SAMPAH [F]") facing -Z toward approaching player
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 72;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(0, 0, canvas.width, 10);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

      ctx.fillStyle = '#fef3c7';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUKU SAMPAH [F]', canvas.width / 2, 33);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillText('CATATAN 11 TAG & 23 ITEM', canvas.width / 2, 56);

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.texturesToDispose.push(texture);

      const signGeo = this.trackGeo(new THREE.PlaneGeometry(1.65, 0.48));
      const signMat = this.trackMat(
        new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
      );
      const signMesh = new THREE.Mesh(signGeo, signMat);
      signMesh.position.set(0, 1.72, 0.32);
      signMesh.rotation.y = Math.PI;
      root.add(signMesh);
    }

    this.group.add(root);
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
