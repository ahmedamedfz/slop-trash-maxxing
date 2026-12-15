import * as THREE from 'three';
import { MACHINE_DEFS, MACHINE_IDS } from '../sim/config/machines';
import { WORLD_ZONES, type GameState, type MachineId } from '../sim/types';
import type { ProceduralTextureSet } from './textures';

interface MachineRig {
  id: MachineId;
  root: THREE.Group;
  lockedGroup: THREE.Group;
  activeGroup: THREE.Group;
  animatedPart: THREE.Object3D;
  beaconMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshStandardMaterial;
  baseAnimY: number;
}

export class FacilitiesManager {
  public readonly group = new THREE.Group();
  private readonly machines = new Map<MachineId, MachineRig>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private scalePanPivot: THREE.Object3D | null = null;
  private lapakRingMat: THREE.MeshStandardMaterial | null = null;
  private elapsed = 0;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'FacilitiesManager';
    this.buildLapakLoak(textures);
    for (const id of MACHINE_IDS) {
      this.buildMachinePad(id, textures);
    }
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

  private buildLapakLoak(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.lapak_loak;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_lapak_loak';

    // Ground glow ring
    const ringGeo = this.trackGeo(new THREE.RingGeometry(zone.radius - 0.3, zone.radius, 32));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        emissive: '#0284c7',
        emissiveIntensity: 0.45,
        roughness: 0.4,
        side: THREE.DoubleSide,
      }),
    );
    this.lapakRingMat = ringMat;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    root.add(ring);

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
    const dummy = new THREE.Object3D();
    const poleCoords: Array<[number, number, number]> = [
      [-2.1, 1.35, -1.7],
      [2.1, 1.35, -1.7],
      [-2.1, 1.2, 1.3],
      [2.1, 1.2, 1.3],
    ];
    for (let i = 0; i < poleCoords.length; i++) {
      dummy.position.set(poleCoords[i][0], poleCoords[i][1], poleCoords[i][2]);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);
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

  private buildMachinePad(id: MachineId, textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES[id];
    const def = MACHINE_DEFS[id];
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = `pad_${id}`;

    // Ground ring pad
    const ringGeo = this.trackGeo(new THREE.RingGeometry(zone.radius - 0.25, zone.radius, 28));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: def.accentHex,
        emissive: def.accentHex,
        emissiveIntensity: 0.2,
        roughness: 0.5,
        side: THREE.DoubleSide,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    root.add(ring);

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
      // Blue-white washing machine housing + spinning front cylinder drum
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
      // Green rotating horizontal drum composter / BSF maggot bin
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
      // Heavy orange steel gantry + bobbing hydraulic crusher ram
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
      // Colorful Thrift boutique rack with coral awning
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
      // press_rdf: Purple hydraulic press frame + compressing platen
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
    const beaconGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 10, 10));
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.set(0, 2.75, 0);
    activeGroup.add(beacon);

    root.add(activeGroup);
    this.group.add(root);

    this.machines.set(id, {
      id,
      root,
      lockedGroup,
      activeGroup,
      animatedPart,
      beaconMat,
      ringMat,
      baseAnimY,
    });
  }

  private buildPosBotPreview(textures: ProceduralTextureSet): void {
    const zone = WORLD_ZONES.pos_bot_preview;
    const root = new THREE.Group();
    root.position.set(zone.x, 0, zone.z);
    root.name = 'pad_pos_bot_preview';

    const ringGeo = this.trackGeo(new THREE.RingGeometry(zone.radius - 0.25, zone.radius, 28));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#facc15',
        emissive: '#ca8a04',
        emissiveIntensity: 0.25,
        roughness: 0.5,
        side: THREE.DoubleSide,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    root.add(ring);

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
   * Synchronizes locked/unlocked machine visuals & live processing animations (zero allocations).
   */
  public syncFacilities(state: GameState, dt: number): void {
    this.elapsed += dt;

    if (this.scalePanPivot) {
      this.scalePanPivot.rotation.z = Math.sin(this.elapsed * 2.1) * 0.07;
    }
    if (this.lapakRingMat) {
      this.lapakRingMat.emissiveIntensity = 0.35 + Math.sin(this.elapsed * 2.6) * 0.15;
    }

    for (let i = 0; i < MACHINE_IDS.length; i++) {
      const id = MACHINE_IDS[i];
      const rig = this.machines.get(id);
      if (!rig) continue;

      const mState = state.machines[id];
      const unlocked = mState && mState.level > 0;
      rig.lockedGroup.visible = !unlocked;
      rig.activeGroup.visible = unlocked;

      if (!unlocked) {
        rig.ringMat.emissiveIntensity = 0.12;
        continue;
      }

      const busy = mState.queue.length > 0;
      const speed = busy ? 4.5 + mState.level * 0.7 : 0.7;

      rig.beaconMat.emissiveIntensity = busy
        ? 0.9 + Math.sin(this.elapsed * 8.0) * 0.5
        : 0.18;
      rig.ringMat.emissiveIntensity = busy
        ? 0.55 + Math.sin(this.elapsed * 4.5) * 0.25
        : 0.22;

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
        // press_rdf
        rig.animatedPart.position.y =
          rig.baseAnimY + Math.sin(this.elapsed * speed * 1.2) * (busy ? 0.32 : 0.04);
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
  }
}
