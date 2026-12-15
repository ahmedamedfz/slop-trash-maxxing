import * as THREE from 'three';
import type { GameState } from '../sim/types';

// Preallocated colors for zero-allocation glove/recoil updates
const _skinColor = new THREE.Color('#e0ac69');
const _rubberGloveColor = new THREE.Color('#38bdf8');
const _cutproofGloveColor = new THREE.Color('#f97316');
const _apdGloveColor = new THREE.Color('#84cc16');
const _vestNormalColor = new THREE.Color('#facc15');
const _vestApdColor = new THREE.Color('#22c55e');
const _recoilFlashColor = new THREE.Color('#ef4444');

export class PlayerCharacterMesh {
  public readonly group = new THREE.Group();
  private readonly bodyRoot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();

  // Dynamic equipped props
  private readonly bootLeft: THREE.Mesh;
  private readonly bootRight: THREE.Mesh;
  private readonly sortingHook: THREE.Group;
  private readonly handMagnet: THREE.Group;
  private readonly backpackMesh: THREE.Mesh;
  private readonly handcartGroup: THREE.Group;
  private readonly motorCartGroup: THREE.Group;

  // Materials updated dynamically
  private readonly vestMat: THREE.MeshStandardMaterial;
  private readonly handMat: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private walkPhase = 0;
  private pickupBobTimer = 0;
  private lastX = 0;
  private lastZ = 0;

  constructor() {
    this.group.name = 'PlayerScavenger';
    this.group.add(this.bodyRoot);

    this.vestMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.65 }),
    );
    this.handMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#e0ac69', roughness: 0.7 }),
    );
    const shirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.78 }),
    );
    const pantsMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 }),
    );
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#e0ac69', roughness: 0.72 }),
    );
    const hatMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.82 }),
    );
    const bootMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.5 }),
    );
    const metalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.3, metalness: 0.8 }),
    );

    // Torso (hi-vis vest over tropical blue shirt)
    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.54, 0.64, 0.32));
    const torso = new THREE.Mesh(torsoGeo, this.vestMat);
    torso.position.y = 1.02;
    torso.castShadow = true;
    this.bodyRoot.add(torso);

    // Head + Sun Hat (Caping / Tropical Cap)
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 12, 10));
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyRoot.add(head);

    const hatGeo = this.trackGeo(new THREE.ConeGeometry(0.42, 0.24, 12));
    const hat = new THREE.Mesh(hatGeo, hatMat);
    hat.position.y = 1.82;
    hat.castShadow = true;
    this.bodyRoot.add(hat);

    // Legs + Safety Boots
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.62, 0.2));
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.26, 0.28));

    this.leftLegPivot.position.set(-0.15, 0.68, 0);
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.y = -0.32;
    leftLeg.castShadow = true;
    this.leftLegPivot.add(leftLeg);
    this.bootLeft = new THREE.Mesh(bootGeo, bootMat);
    this.bootLeft.position.set(0, -0.54, 0.04);
    this.bootLeft.visible = false;
    this.leftLegPivot.add(this.bootLeft);
    this.bodyRoot.add(this.leftLegPivot);

    this.rightLegPivot.position.set(0.15, 0.68, 0);
    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.y = -0.32;
    rightLeg.castShadow = true;
    this.rightLegPivot.add(rightLeg);
    this.bootRight = new THREE.Mesh(bootGeo, bootMat);
    this.bootRight.position.set(0, -0.54, 0.04);
    this.bootRight.visible = false;
    this.rightLegPivot.add(this.bootRight);
    this.bodyRoot.add(this.rightLegPivot);

    // Arms + Hands (Gloves)
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.15, 0.46, 0.16));
    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.1, 8, 8));

    this.leftArmPivot.position.set(-0.36, 1.24, 0);
    const leftArm = new THREE.Mesh(armGeo, shirtMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    this.leftArmPivot.add(leftArm);
    const leftHand = new THREE.Mesh(handGeo, this.handMat);
    leftHand.position.y = -0.48;
    this.leftArmPivot.add(leftHand);
    this.bodyRoot.add(this.leftArmPivot);

    this.rightArmPivot.position.set(0.36, 1.24, 0);
    const rightArm = new THREE.Mesh(armGeo, shirtMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    this.rightArmPivot.add(rightArm);
    const rightHand = new THREE.Mesh(handGeo, this.handMat);
    rightHand.position.y = -0.48;
    this.rightArmPivot.add(rightHand);
    this.bodyRoot.add(this.rightArmPivot);

    // Equipped Tool: Sorting Hook (right hand)
    this.sortingHook = new THREE.Group();
    this.sortingHook.position.set(0, -0.5, 0.15);
    const hookShaft = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 6)), metalMat);
    hookShaft.rotation.x = Math.PI / 2;
    hookShaft.position.z = 0.25;
    this.sortingHook.add(hookShaft);
    this.sortingHook.visible = false;
    this.rightArmPivot.add(this.sortingHook);

    // Equipped Tool: Hand Magnet (left hand)
    this.handMagnet = new THREE.Group();
    this.handMagnet.position.set(0, -0.5, 0.18);
    const magMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.35, metalness: 0.5 }));
    const magMesh = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.14, 0.045, 6, 10, Math.PI)), magMat);
    magMesh.rotation.x = Math.PI / 2;
    this.handMagnet.add(magMesh);
    this.handMagnet.visible = false;
    this.leftArmPivot.add(this.handMagnet);

    // Equipped Bags: Colorful Woven Sack on back
    const sackMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#22c55e', roughness: 0.85 }));
    this.backpackMesh = new THREE.Mesh(this.trackGeo(new THREE.DodecahedronGeometry(0.34, 0)), sackMat);
    this.backpackMesh.position.set(0, 1.04, -0.36);
    this.backpackMesh.castShadow = true;
    this.backpackMesh.visible = false;
    this.bodyRoot.add(this.backpackMesh);

    // Equipped Vehicle 1: Push Handcart (Gerobak Dorong)
    this.handcartGroup = new THREE.Group();
    this.handcartGroup.position.set(0, 0, -1.35);
    const cartMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.65 }));
    const cartBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 0.65, 1.15)), cartMat);
    cartBox.position.y = 0.62;
    cartBox.castShadow = true;
    this.handcartGroup.add(cartBox);
    const wheelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8 }));
    const cartWheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 1.12, 10));
    cartWheelGeo.rotateZ(Math.PI / 2);
    const cartAxle = new THREE.Mesh(cartWheelGeo, wheelMat);
    cartAxle.position.y = 0.28;
    this.handcartGroup.add(cartAxle);
    this.handcartGroup.visible = false;
    this.group.add(this.handcartGroup);

    // Equipped Vehicle 2: Motorized Waste Cart (Gerobak Motor)
    this.motorCartGroup = new THREE.Group();
    this.motorCartGroup.position.set(0, 0, -1.65);
    const motorMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.4, metalness: 0.35 }));
    const motorBed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.25, 0.82, 1.65)), motorMat);
    motorBed.position.y = 0.72;
    motorBed.castShadow = true;
    this.motorCartGroup.add(motorBed);
    const motorAxle = new THREE.Mesh(cartWheelGeo, wheelMat);
    motorAxle.position.set(0, 0.3, -0.15);
    motorAxle.scale.set(1.25, 1.25, 1.25);
    this.motorCartGroup.add(motorAxle);
    this.motorCartGroup.visible = false;
    this.group.add(this.motorCartGroup);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  public triggerPickupBob(): void {
    this.pickupBobTimer = 0.26;
  }

  /**
   * Updates position, facing, walk cycle, recoil flash, and equipped gear visibility.
   * Zero per-frame heap allocations!
   */
  public update(state: GameState, x: number, z: number, dt: number): void {
    const dx = x - this.lastX;
    const dz = z - this.lastZ;
    const dist = Math.hypot(dx, dz);
    this.lastX = x;
    this.lastZ = z;

    this.group.position.set(x, 0, z);

    // Smoothly turn to face movement direction
    if (dist > 0.004) {
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * Math.min(1, dt * 14);

      this.walkPhase += dist * 5.2;
      const swing = Math.sin(this.walkPhase) * 0.65;
      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.8;
      this.rightArmPivot.rotation.x = swing * 0.8;
      this.bodyRoot.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.08;
    } else {
      // Gently return limbs to idle
      const relax = Math.min(1, dt * 10);
      this.leftLegPivot.rotation.x *= 1 - relax;
      this.rightLegPivot.rotation.x *= 1 - relax;
      this.leftArmPivot.rotation.x *= 1 - relax;
      this.rightArmPivot.rotation.x *= 1 - relax;
      this.bodyRoot.position.y *= 1 - relax;
    }

    // Pickup bob dip
    if (this.pickupBobTimer > 0) {
      this.pickupBobTimer = Math.max(0, this.pickupBobTimer - dt);
      const p = Math.sin((this.pickupBobTimer / 0.26) * Math.PI);
      this.bodyRoot.rotation.x = p * 0.35;
    } else {
      this.bodyRoot.rotation.x = 0;
    }

    // Recoil red flash & shake on Sharp hazard hit
    const recoil = state.player.recoilTimerSec;
    if (recoil > 0) {
      this.bodyRoot.position.x = Math.sin(recoil * 48) * 0.14;
      this.vestMat.color.copy(_recoilFlashColor);
      this.vestMat.emissive.copy(_recoilFlashColor);
      this.vestMat.emissiveIntensity = 0.65;
    } else {
      this.bodyRoot.position.x = 0;
      const hasApd = state.tools.apd_full > 0;
      this.vestMat.color.copy(hasApd ? _vestApdColor : _vestNormalColor);
      this.vestMat.emissiveIntensity = 0;
    }

    // Equipped PPE / Tools visibility
    if (state.tools.apd_full > 0) {
      this.handMat.color.copy(_apdGloveColor);
    } else if (state.tools.cutproof_gloves > 0) {
      this.handMat.color.copy(_cutproofGloveColor);
    } else if (state.tools.rubber_gloves > 0) {
      this.handMat.color.copy(_rubberGloveColor);
    } else {
      this.handMat.color.copy(_skinColor);
    }

    const showBoots = state.tools.safety_boots > 0 || state.tools.apd_full > 0;
    this.bootLeft.visible = showBoots;
    this.bootRight.visible = showBoots;

    this.sortingHook.visible = state.tools.sorting_hook > 0;
    this.handMagnet.visible = state.tools.hand_magnet > 0;

    const totalBagLevels =
      state.bags.bag_organic +
      state.bags.bag_paper_textile +
      state.bags.bag_plastic +
      state.bags.bag_metal_glass +
      state.bags.bag_hazmat;
    this.backpackMesh.visible = totalBagLevels > 0;
    if (totalBagLevels > 0) {
      const bagScale = 0.85 + Math.min(0.65, totalBagLevels * 0.045);
      this.backpackMesh.scale.set(bagScale, bagScale, bagScale);
    }

    const hasMotorCart = state.tools.motor_cart > 0;
    const hasHandcart = state.tools.handcart > 0 && !hasMotorCart;
    this.handcartGroup.visible = hasHandcart;
    this.motorCartGroup.visible = hasMotorCart;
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
