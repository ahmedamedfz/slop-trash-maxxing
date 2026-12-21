import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MATERIAL_BY_ID } from '../sim/config/materialCatalog';
import { getBagCapacity, getBagUsedCount } from '../sim/tagEngine';
import type { BagId, GameState } from '../sim/types';

// Preallocated colors & scratch transforms for zero-allocation update()
const _skinColor = new THREE.Color('#e0ac69');
const _shirtNormalColor = new THREE.Color('#0284c7');
const _grimeTintColor = new THREE.Color('#5c462e');
const _rubberGloveColor = new THREE.Color('#38bdf8');
const _cutproofGloveColor = new THREE.Color('#f97316');
const _apdGloveColor = new THREE.Color('#84cc16');
const _vestNormalColor = new THREE.Color('#facc15');
const _vestApdColor = new THREE.Color('#22c55e');
const _recoilFlashColor = new THREE.Color('#ef4444');
const _tmpColor = new THREE.Color();

const _sPos = new THREE.Vector3();
const _sQuat = new THREE.Quaternion();
const _sScale = new THREE.Vector3();
const _sMat = new THREE.Matrix4();

const ACTIVE_BAG_SLOTS: ReadonlyArray<{
  bagId: BagId;
  color: string;
  x: number;
  y: number;
  z: number;
}> = [
  { bagId: 'bag_plastic', color: '#38bdf8', x: -0.18, y: 1.06, z: -0.34 },
  { bagId: 'bag_paper_textile', color: '#d4a373', x: 0.18, y: 1.06, z: -0.34 },
  { bagId: 'bag_organic', color: '#52b788', x: -0.26, y: 0.78, z: -0.26 },
  { bagId: 'bag_metal_glass', color: '#e63946', x: 0.26, y: 0.78, z: -0.26 },
];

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
  private readonly sacksInstanced: THREE.InstancedMesh;
  private readonly starterBottle: THREE.Mesh;
  private readonly carriedCargoMesh: THREE.Mesh;
  private readonly carriedCargoMat: THREE.MeshStandardMaterial;
  private readonly handcartGroup: THREE.Group;
  private readonly handcartCargo: THREE.Group;
  private readonly motorCartGroup: THREE.Group;
  private readonly motorCartCargo: THREE.Group;
  private readonly cargoBikeMesh: THREE.Mesh;
  private readonly pickupTruckMesh: THREE.Mesh;
  private readonly miniDumpTruckMesh: THREE.Mesh;

  // Materials updated dynamically
  private readonly vestMat: THREE.MeshStandardMaterial;
  private readonly shirtMat: THREE.MeshStandardMaterial;
  private readonly handMat: THREE.MeshStandardMaterial;
  private readonly headlampLensMat: THREE.MeshStandardMaterial;
  private readonly headlampLight: THREE.SpotLight;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private walkPhase = 0;
  private animClock = 0;
  private pickupBobTimer = 0;
  private nguliPumpTimer = 0;
  private lastX = 0;
  private lastZ = 0;

  constructor() {
    this.group.name = 'PlayerScavenger';
    // Start facing -Z (toward the Bantar Gebang mountain) so back faces the chase camera
    this.group.rotation.y = Math.PI;
    this.group.add(this.bodyRoot);

    this.vestMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.62 }),
    );
    this.shirtMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.78 }),
    );
    this.handMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#e0ac69', roughness: 0.7 }),
    );
    const stripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        emissive: '#e2e8f0',
        emissiveIntensity: 0.15,
        roughness: 0.35,
      }),
    );
    const pantsMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 }),
    );
    const bootMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.48 }),
    );
    const metalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.28, metalness: 0.82 }),
    );
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#92400e', roughness: 0.85 }),
    );

    // Torso (crisp hi-vis vest with reflective back stripes for strong back-view readability)
    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 0.66, 0.34));
    const torso = new THREE.Mesh(torsoGeo, this.vestMat);
    torso.position.y = 1.02;
    torso.castShadow = true;
    this.bodyRoot.add(torso);

    const stripeGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.08, 0.36));
    const backStripe = new THREE.Mesh(stripeGeo, stripeMat);
    backStripe.position.y = 0.94;
    this.bodyRoot.add(backStripe);

    // Head + Recognizable Indonesian Caping (wide woven tropical sun hat) merged into 1 draw call!
    const headCapingParts: Array<{ geo: THREE.BufferGeometry; color: string }> = [];
    const hGeo = new THREE.SphereGeometry(0.23, 12, 10).toNonIndexed();
    hGeo.translate(0, 1.56, 0);
    headCapingParts.push({ geo: hGeo, color: '#e0ac69' });

    const cCone = new THREE.ConeGeometry(0.54, 0.28, 16).toNonIndexed();
    cCone.translate(0, 1.84, 0);
    headCapingParts.push({ geo: cCone, color: '#eab308' });

    const cRim = new THREE.TorusGeometry(0.53, 0.032, 6, 16).toNonIndexed();
    cRim.rotateX(Math.PI / 2);
    cRim.translate(0, 1.71, 0);
    headCapingParts.push({ geo: cRim, color: '#92400e' });

    const lampHousing = new THREE.BoxGeometry(0.16, 0.1, 0.12).toNonIndexed();
    lampHousing.translate(0, 1.76, 0.42);
    headCapingParts.push({ geo: lampHousing, color: '#1e293b' });

    const preparedHead: THREE.BufferGeometry[] = [];
    for (let i = 0; i < headCapingParts.length; i++) {
      const part = headCapingParts[i];
      if (!part.geo.getAttribute('normal')) part.geo.computeVertexNormals();
      const vCount = part.geo.getAttribute('position').count;
      if (!part.geo.getAttribute('uv')) {
        part.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
      }
      _tmpColor.set(part.color);
      const cols = new Float32Array(vCount * 3);
      for (let v = 0; v < vCount; v++) {
        cols[v * 3] = _tmpColor.r;
        cols[v * 3 + 1] = _tmpColor.g;
        cols[v * 3 + 2] = _tmpColor.b;
      }
      part.geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      preparedHead.push(part.geo);
    }
    const mergedHeadGeo = mergeGeometries(preparedHead, false);
    for (let i = 0; i < preparedHead.length; i++) preparedHead[i].dispose();
    if (!mergedHeadGeo) {
      throw new Error('Failed to merge player head & caping geometry');
    }
    this.trackGeo(mergedHeadGeo);

    const headCapingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.82,
      }),
    );
    const headCapingMesh = new THREE.Mesh(mergedHeadGeo, headCapingMat);
    headCapingMesh.castShadow = true;
    this.bodyRoot.add(headCapingMesh);

    // Tier 2 Surprise Night Headlamp: glowing lens + warm SpotLight mounted on caping front (+Z)
    this.headlampLensMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fef9c3',
        emissive: '#fde047',
        emissiveIntensity: 0.12,
        roughness: 0.15,
      }),
    );
    const lensGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 10));
    lensGeo.rotateX(Math.PI / 2);
    const headlampLens = new THREE.Mesh(lensGeo, this.headlampLensMat);
    headlampLens.position.set(0, 1.76, 0.49);
    this.bodyRoot.add(headlampLens);

    this.headlampLight = new THREE.SpotLight('#fff3cc', 0, 22, Math.PI / 4.8, 0.58, 1.15);
    this.headlampLight.position.set(0, 1.76, 0.52);
    this.headlampLight.castShadow = false;
    this.headlampLight.visible = false;
    const headlampTarget = new THREE.Object3D();
    headlampTarget.position.set(0, 0.2, 8.0);
    this.bodyRoot.add(headlampTarget);
    this.headlampLight.target = headlampTarget;
    this.bodyRoot.add(this.headlampLight);

    // Legs + Heavy Safety Boots
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.62, 0.2));
    const bootGeo = this.trackGeo(new THREE.BoxGeometry(0.23, 0.28, 0.3));

    this.leftLegPivot.position.set(-0.15, 0.68, 0);
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.y = -0.32;
    leftLeg.castShadow = true;
    this.leftLegPivot.add(leftLeg);
    this.bootLeft = new THREE.Mesh(bootGeo, bootMat);
    this.bootLeft.position.set(0, -0.53, 0.04);
    this.bootLeft.visible = false;
    this.leftLegPivot.add(this.bootLeft);
    this.bodyRoot.add(this.leftLegPivot);

    this.rightLegPivot.position.set(0.15, 0.68, 0);
    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.y = -0.32;
    rightLeg.castShadow = true;
    this.rightLegPivot.add(rightLeg);
    this.bootRight = new THREE.Mesh(bootGeo, bootMat);
    this.bootRight.position.set(0, -0.53, 0.04);
    this.bootRight.visible = false;
    this.rightLegPivot.add(this.bootRight);
    this.bodyRoot.add(this.rightLegPivot);

    // Arms + Hands (Gloves)
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.15, 0.46, 0.16));
    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.105, 8, 8));

    this.leftArmPivot.position.set(-0.37, 1.24, 0);
    const leftArm = new THREE.Mesh(armGeo, this.shirtMat);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    this.leftArmPivot.add(leftArm);
    const leftHand = new THREE.Mesh(handGeo, this.handMat);
    leftHand.position.y = -0.48;
    this.leftArmPivot.add(leftHand);
    this.bodyRoot.add(this.leftArmPivot);

    this.rightArmPivot.position.set(0.37, 1.24, 0);
    const rightArm = new THREE.Mesh(armGeo, this.shirtMat);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    this.rightArmPivot.add(rightArm);
    const rightHand = new THREE.Mesh(handGeo, this.handMat);
    rightHand.position.y = -0.48;
    this.rightArmPivot.add(rightHand);
    this.bodyRoot.add(this.rightArmPivot);

    // Equipped Tool: Sorting Hook (right hand / side-belt)
    this.sortingHook = new THREE.Group();
    this.sortingHook.position.set(0.04, -0.48, 0.12);
    const hookShaft = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.85, 6)),
      woodMat,
    );
    hookShaft.rotation.x = Math.PI / 2 - 0.18;
    hookShaft.position.z = 0.28;
    this.sortingHook.add(hookShaft);
    const hookTip = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.09, 0.024, 6, 8, Math.PI * 1.2)),
      metalMat,
    );
    hookTip.position.set(0, -0.05, 0.7);
    hookTip.rotation.y = Math.PI / 2;
    this.sortingHook.add(hookTip);
    this.sortingHook.visible = false;
    this.rightArmPivot.add(this.sortingHook);

    // Equipped Tool: Hand Magnet (left hand / side-belt)
    this.handMagnet = new THREE.Group();
    this.handMagnet.position.set(-0.04, -0.48, 0.16);
    const magMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ef4444', roughness: 0.35, metalness: 0.5 }),
    );
    const magMesh = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.14, 0.045, 6, 10, Math.PI)),
      magMat,
    );
    magMesh.rotation.x = Math.PI / 2;
    this.handMagnet.add(magMesh);
    this.handMagnet.visible = false;
    this.leftArmPivot.add(this.handMagnet);

    // Diegetic Back/Waist Colored Sacks (1 InstancedMesh = 1 draw call for all 4 group sacks!)
    const sackGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.24, 0));
    const sackMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82 }),
    );
    this.sacksInstanced = new THREE.InstancedMesh(sackGeo, sackMat, ACTIVE_BAG_SLOTS.length);
    this.sacksInstanced.castShadow = true;
    for (let i = 0; i < ACTIVE_BAG_SLOTS.length; i++) {
      _tmpColor.set(ACTIVE_BAG_SLOTS[i].color);
      this.sacksInstanced.setColorAt(i, _tmpColor);
    }
    if (this.sacksInstanced.instanceColor) {
      this.sacksInstanced.instanceColor.needsUpdate = true;
    }
    this.bodyRoot.add(this.sacksInstanced);

    // Bare-hands starter indicator: held clear PET bottle when carrying 1 bottle with no bags yet
    const petMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.2,
        transparent: true,
        opacity: 0.88,
      }),
    );
    this.starterBottle = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.08, 0.085, 0.32, 8)),
      petMat,
    );
    this.starterBottle.position.set(0, -0.5, 0.14);
    this.starterBottle.rotation.x = 0.35;
    this.starterBottle.visible = false;
    this.rightArmPivot.add(this.starterBottle);

    // Physical bulky carried cargo (25 kg bale / drum / sack on shoulder or inside cart bed!)
    this.carriedCargoMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.72 }),
    );
    this.carriedCargoMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.72, 0.52, 0.56)),
      this.carriedCargoMat,
    );
    this.carriedCargoMesh.visible = false;
    this.carriedCargoMesh.castShadow = true;
    this.group.add(this.carriedCargoMesh);

    // Equipped Vehicle 1: Push Handcart (Gerobak Dorong) with diegetic rising trash pile
    this.handcartGroup = new THREE.Group();
    this.handcartGroup.position.set(0, 0, -1.42);
    const cartMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.6 }),
    );
    const cartBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.02, 0.56, 1.24)), cartMat);
    cartBox.position.y = 0.58;
    cartBox.castShadow = true;
    this.handcartGroup.add(cartBox);

    // Handle bars reaching toward player's waist
    const handleGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.06, 0.65));
    const handleL = new THREE.Mesh(handleGeo, woodMat);
    handleL.position.set(-0.36, 0.78, 0.84);
    this.handcartGroup.add(handleL);
    const handleR = new THREE.Mesh(handleGeo, woodMat);
    handleR.position.set(0.36, 0.78, 0.84);
    this.handcartGroup.add(handleR);

    const wheelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.8 }),
    );
    const cartWheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.3, 0.3, 1.18, 10));
    cartWheelGeo.rotateZ(Math.PI / 2);
    const cartAxle = new THREE.Mesh(cartWheelGeo, wheelMat);
    cartAxle.position.y = 0.3;
    this.handcartGroup.add(cartAxle);

    this.handcartCargo = this.buildCartCargoPile(0.86, 1.05);
    this.handcartCargo.position.set(0, 0.52, 0);
    this.handcartGroup.add(this.handcartCargo);

    this.handcartGroup.visible = false;
    this.group.add(this.handcartGroup);

    // Equipped Vehicle 2: Motorized Waste Cart (Gerobak Motor) with larger diegetic cargo pile
    this.motorCartGroup = new THREE.Group();
    this.motorCartGroup.position.set(0, 0, -1.78);
    const motorMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.38, metalness: 0.35 }),
    );
    const motorBed = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.3, 0.72, 1.72)),
      motorMat,
    );
    motorBed.position.y = 0.66;
    motorBed.castShadow = true;
    this.motorCartGroup.add(motorBed);

    const motorAxle = new THREE.Mesh(cartWheelGeo, wheelMat);
    motorAxle.position.set(0, 0.32, -0.15);
    motorAxle.scale.set(1.25, 1.25, 1.25);
    this.motorCartGroup.add(motorAxle);

    this.motorCartCargo = this.buildCartCargoPile(1.12, 1.48);
    this.motorCartCargo.position.set(0, 0.62, 0);
    this.motorCartGroup.add(this.motorCartCargo);

    this.motorCartGroup.visible = false;
    this.group.add(this.motorCartGroup);

    // Phase M1.3: Merged 1-draw-call distinctive vehicles (PM Three.js asset spec)
    const buildMergedVehicle = (
      parts: Array<{ geo: THREE.BufferGeometry; color: string; x: number; y: number; z: number; rx?: number }>,
    ): THREE.Mesh => {
      const prepared: THREE.BufferGeometry[] = [];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const g = p.geo.toNonIndexed();
        if (p.rx) g.rotateX(p.rx);
        g.translate(p.x, p.y, p.z);
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        const vCount = g.getAttribute('position').count;
        if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
        _tmpColor.set(p.color);
        const cols = new Float32Array(vCount * 3);
        for (let v = 0; v < vCount; v++) {
          cols[v * 3] = _tmpColor.r;
          cols[v * 3 + 1] = _tmpColor.g;
          cols[v * 3 + 2] = _tmpColor.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        prepared.push(g);
      }
      const merged = mergeGeometries(prepared, false);
      for (let i = 0; i < prepared.length; i++) prepared[i].dispose();
      const mat = this.trackMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 }));
      const mesh = new THREE.Mesh(this.trackGeo(merged!), mat);
      mesh.castShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };

    // 1. Cargo Bike / Onthel Sampah (black frame, front wood box, 2 thin wheels)
    this.cargoBikeMesh = buildMergedVehicle([
      { geo: new THREE.BoxGeometry(0.14, 0.14, 1.7), color: '#1e293b', x: 0, y: 0.45, z: 0.25 },
      { geo: new THREE.BoxGeometry(0.75, 0.08, 0.08), color: '#cbd5e1', x: 0, y: 0.96, z: 0.45 },
      { geo: new THREE.BoxGeometry(0.82, 0.52, 0.85), color: '#b45309', x: 0, y: 0.62, z: 0.88 },
      { geo: new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), color: '#0f172a', x: 0, y: 0.32, z: -0.52, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), color: '#0f172a', x: 0, y: 0.32, z: 1.02, rx: Math.PI / 2 },
    ]);

    // 2. Pickup Truck (white L300/GranMax cab, dark windshield, open steel bed, 4 wheels)
    this.pickupTruckMesh = buildMergedVehicle([
      { geo: new THREE.BoxGeometry(1.75, 1.25, 1.35), color: '#f1f5f9', x: 0, y: 1.02, z: 0.95 },
      { geo: new THREE.BoxGeometry(1.55, 0.52, 0.14), color: '#1e293b', x: 0, y: 1.28, z: 1.60 },
      { geo: new THREE.BoxGeometry(1.72, 0.68, 2.3), color: '#cbd5e1', x: 0, y: 0.78, z: -1.15 },
      { geo: new THREE.BoxGeometry(1.54, 0.12, 2.1), color: '#334155', x: 0, y: 1.08, z: -1.15 },
      { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), color: '#0f172a', x: -0.88, y: 0.36, z: 0.95, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), color: '#0f172a', x: 0.88, y: 0.36, z: 0.95, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), color: '#0f172a', x: -0.88, y: 0.36, z: -1.55, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.36, 0.36, 0.22, 12), color: '#0f172a', x: 0.88, y: 0.36, z: -1.55, rx: Math.PI / 2 },
    ]);

    // 3. Mini Dump Truck / Truk Engkel TPA (industrial yellow cab, black grille, tall steel dump bed)
    this.miniDumpTruckMesh = buildMergedVehicle([
      { geo: new THREE.BoxGeometry(1.95, 1.48, 1.45), color: '#eab308', x: 0, y: 1.18, z: 1.15 },
      { geo: new THREE.BoxGeometry(1.75, 0.56, 0.16), color: '#1e293b', x: 0, y: 1.44, z: 1.85 },
      { geo: new THREE.BoxGeometry(1.4, 0.38, 0.12), color: '#0f172a', x: 0, y: 0.72, z: 1.86 },
      { geo: new THREE.BoxGeometry(1.95, 0.95, 2.7), color: '#475569', x: 0, y: 1.02, z: -1.15 },
      { geo: new THREE.BoxGeometry(1.85, 0.22, 2.55), color: '#f59e0b', x: 0, y: 1.54, z: -1.15 },
      { geo: new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12), color: '#0f172a', x: -0.96, y: 0.42, z: 1.15, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12), color: '#0f172a', x: 0.96, y: 0.42, z: 1.15, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12), color: '#0f172a', x: -0.96, y: 0.42, z: -1.65, rx: Math.PI / 2 },
      { geo: new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12), color: '#0f172a', x: 0.96, y: 0.42, z: -1.65, rx: Math.PI / 2 },
    ]);
  }

  /** Builds a colorful multi-chunk cargo mound inside a cart bed (1 InstancedMesh = 1 draw call). */
  private buildCartCargoPile(width: number, length: number): THREE.Group {
    const g = new THREE.Group();
    const chunkGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.24, 0));
    const chunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 }),
    );
    const offsets: Array<[number, number, number, string, number]> = [
      [-0.22 * width, 0.2, -0.22 * length, '#38bdf8', 1.1],
      [0.2 * width, 0.22, -0.18 * length, '#d4a373', 1.05],
      [0, 0.34, 0.02 * length, '#52b788', 1.2],
      [-0.2 * width, 0.2, 0.22 * length, '#e63946', 1.0],
      [0.22 * width, 0.24, 0.2 * length, '#facc15', 1.05],
      [0.02 * width, 0.44, -0.08 * length, '#fb923c', 0.95],
    ];
    const inst = new THREE.InstancedMesh(chunkGeo, chunkMat, offsets.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, oz, hex, sc] = offsets[i];
      dummy.position.set(ox, oy, oz);
      dummy.rotation.set(i * 0.6, i * 1.1, i * 0.4);
      dummy.scale.set(sc * 1.15, sc * 0.85, sc * 1.15);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      _tmpColor.set(hex);
      inst.setColorAt(i, _tmpColor);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    g.add(inst);
    return g;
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

  public triggerNguliPump(): void {
    this.nguliPumpTimer = 0.55;
  }

  public getFacingYaw(): number {
    return this.group.rotation.y;
  }

  /**
   * Updates position (including mound elevation y), facing, walk cycle, meta animations
   * (Sharp recoil, Dirty grime bobble, Exhausted slouch), and diegetic sacks/cart cargo fill.
   * Zero per-frame heap allocations!
   */
  public update(
    state: GameState,
    x: number,
    z: number,
    dt: number,
    y = 0,
    nightFactor = 0,
  ): void {
    this.animClock += dt;

    // Tier 2 Surprise Night Headlamp: automatically fades ON during dusk/night
    const clampedNight = Math.max(0, Math.min(1, nightFactor));
    this.headlampLensMat.emissiveIntensity = 0.12 + clampedNight * 2.9;
    const lampOn = clampedNight > 0.02;
    this.headlampLight.visible = lampOn;
    if (lampOn) {
      this.headlampLight.intensity = clampedNight * 11.5;
    }
    const dx = x - this.lastX;
    const dz = z - this.lastZ;
    const dist = Math.hypot(dx, dz);
    this.lastX = x;
    this.lastZ = z;

    const trapped = Boolean(state.player.sinkTrap?.active);
    this.group.position.set(x, trapped ? y - 0.28 : y, z);

    const exhausted = state.player.exhaustedTimerSec > 0;
    const dirtyTimer = state.player.dirtyFeedbackTimerSec ?? 0;

    // Smoothly turn to face movement direction (disabled while Terjeblos trapped)
    if (trapped) {
      // Struggling wiggle animation while sunk into trash gap
      const kick = Math.sin(this.animClock * 24);
      this.leftLegPivot.rotation.x = kick * 0.28;
      this.rightLegPivot.rotation.x = -kick * 0.28;
      this.leftArmPivot.rotation.x = -1.05 + Math.sin(this.animClock * 28) * 0.45;
      this.rightArmPivot.rotation.x = -1.05 - Math.sin(this.animClock * 28) * 0.45;
      this.bodyRoot.position.y = Math.abs(kick) * 0.04;
    } else if (dist > 0.004) {
      const targetYaw = Math.atan2(dx, dz);
      let diff = targetYaw - this.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.group.rotation.y += diff * Math.min(1, dt * 14);

      const cadence = exhausted ? 3.2 : dirtyTimer > 0 ? 4.0 : 5.4;
      this.walkPhase += dist * cadence;
      const swing = Math.sin(this.walkPhase) * (exhausted ? 0.42 : 0.65);
      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.8;
      this.rightArmPivot.rotation.x = swing * 0.8;
      this.bodyRoot.position.y = Math.abs(Math.sin(this.walkPhase)) * (exhausted ? 0.04 : 0.08);
    } else {
      const relax = Math.min(1, dt * 10);
      this.leftLegPivot.rotation.x *= 1 - relax;
      this.rightLegPivot.rotation.x *= 1 - relax;
      this.leftArmPivot.rotation.x *= 1 - relax;
      this.rightArmPivot.rotation.x *= 1 - relax;
      this.bodyRoot.position.y *= 1 - relax;
    }

    // Meta Animations: Terjeblos struggle, Pickup dip, Exhausted slouched panting, Dirty sweat bobble
    let targetBodyPitch = 0;
    let targetBodyRoll = 0;

    if (trapped) {
      targetBodyPitch += 0.14 + Math.sin(this.animClock * 20) * 0.1;
      targetBodyRoll += Math.sin(this.animClock * 26) * 0.18;
    }

    if (this.pickupBobTimer > 0) {
      this.pickupBobTimer = Math.max(0, this.pickupBobTimer - dt);
      const p = Math.sin((this.pickupBobTimer / 0.26) * Math.PI);
      targetBodyPitch += p * 0.36;
    }

    if (this.nguliPumpTimer > 0) {
      this.nguliPumpTimer = Math.max(0, this.nguliPumpTimer - dt);
      const pump = Math.sin(this.animClock * 26) * 0.65;
      targetBodyPitch += 0.2 + Math.abs(pump) * 0.14;
      this.leftArmPivot.rotation.x = -0.9 + pump;
      this.rightArmPivot.rotation.x = -0.9 - pump;
      this.bodyRoot.position.y += Math.abs(pump) * 0.05;
    }

    if (exhausted && !trapped) {
      // Slouched panting posture
      const pant = Math.sin(this.animClock * 8.5);
      targetBodyPitch += 0.34 + pant * 0.07;
      this.bodyRoot.position.y -= 0.08 - pant * 0.025;
      this.leftArmPivot.rotation.x += 0.25;
      this.rightArmPivot.rotation.x += 0.25;
    }

    if (dirtyTimer > 0) {
      // Subtle brownish/sweat bobble
      targetBodyRoll += Math.sin(this.animClock * 16) * 0.08;
    }

    this.bodyRoot.rotation.x = targetBodyPitch;
    this.bodyRoot.rotation.z = targetBodyRoll;

    // Recoil red flash & jolt shake on Sharp hazard hit
    const recoil = state.player.recoilTimerSec;
    if (recoil > 0) {
      this.bodyRoot.position.x = Math.sin(recoil * 52) * 0.15;
      this.vestMat.color.copy(_recoilFlashColor);
      this.vestMat.emissive.copy(_recoilFlashColor);
      this.vestMat.emissiveIntensity = 0.65;
    } else {
      this.bodyRoot.position.x = 0;
      const hasApd = state.tools.apd_full > 0;
      this.vestMat.color.copy(hasApd ? _vestApdColor : _vestNormalColor);
      this.vestMat.emissiveIntensity = 0;
    }

    // Gloves & Dirty grime tint on hands/arms
    if (state.tools.apd_full > 0) {
      this.handMat.color.copy(_apdGloveColor);
    } else if (state.tools.cutproof_gloves > 0) {
      this.handMat.color.copy(_cutproofGloveColor);
    } else if (state.tools.rubber_gloves > 0) {
      this.handMat.color.copy(_rubberGloveColor);
    } else {
      this.handMat.color.copy(_skinColor);
    }

    this.shirtMat.color.copy(_shirtNormalColor);
    if (dirtyTimer > 0) {
      const grimeAlpha = Math.min(0.68, dirtyTimer * 0.55);
      this.handMat.color.lerp(_grimeTintColor, grimeAlpha);
      this.shirtMat.color.lerp(_grimeTintColor, grimeAlpha * 0.55);
    }

    const showBoots = state.tools.safety_boots > 0 || state.tools.apd_full > 0;
    this.bootLeft.visible = showBoots;
    this.bootRight.visible = showBoots;

    this.sortingHook.visible = state.tools.sorting_hook > 0;
    this.handMagnet.visible = state.tools.hand_magnet > 0;

    // Diegetic Back/Waist Colored Sacks: scale & bulge based on bag level + live fill ratio (0..1)
    let totalUsed = 0;
    let totalCap = 0;
    let unlockedBagCount = 0;

    for (let i = 0; i < ACTIVE_BAG_SLOTS.length; i++) {
      const slot = ACTIVE_BAG_SLOTS[i];
      const lvl = state.bags[slot.bagId] ?? 0;
      const cap = getBagCapacity(state, slot.bagId);
      const used = getBagUsedCount(state, slot.bagId);

      totalUsed += used;
      totalCap += cap;

      if (lvl > 0) {
        unlockedBagCount++;
        const ratio = cap > 0 ? Math.min(1, used / cap) : 0;
        const baseScale = 0.62 + Math.min(0.28, lvl * 0.045);
        const bulgeXZ = baseScale * (0.85 + ratio * 0.65);
        const bulgeY = baseScale * (0.9 + ratio * 0.55);
        _sPos.set(slot.x, slot.y, slot.z - ratio * 0.08);
        _sScale.set(bulgeXZ, bulgeY, bulgeXZ);
        _sMat.compose(_sPos, _sQuat, _sScale);
      } else {
        _sPos.set(0, -10, 0);
        _sScale.set(0, 0, 0);
        _sMat.compose(_sPos, _sQuat, _sScale);
      }
      this.sacksInstanced.setMatrixAt(i, _sMat);
    }
    this.sacksInstanced.visible = unlockedBagCount > 0;
    if (unlockedBagCount > 0) {
      this.sacksInstanced.instanceMatrix.needsUpdate = true;
    }

    // Bare-hands starter bottle visibility
    this.starterBottle.visible = unlockedBagCount === 0 && totalUsed > 0;

    // Diegetic Cart / Vehicle Progression: only highest unlocked vehicle is visible
    const totalFillRatio = totalCap > 0 ? Math.min(1, totalUsed / totalCap) : 0;
    const hasDumpTruck = (state.tools.mini_dump_truck ?? 0) > 0;
    const hasPickup = (state.tools.pickup_truck ?? 0) > 0 && !hasDumpTruck;
    const hasMotorCart = (state.tools.motor_cart ?? 0) > 0 && !hasDumpTruck && !hasPickup;
    const hasCargoBike = (state.tools.cargo_bike ?? 0) > 0 && !hasDumpTruck && !hasPickup && !hasMotorCart;
    const hasHandcart = (state.tools.handcart ?? 0) > 0 && !hasDumpTruck && !hasPickup && !hasMotorCart && !hasCargoBike;

    this.miniDumpTruckMesh.visible = hasDumpTruck;
    this.pickupTruckMesh.visible = hasPickup;
    this.cargoBikeMesh.visible = hasCargoBike;
    this.handcartGroup.visible = hasHandcart;
    if (hasHandcart) {
      this.handcartCargo.visible = totalUsed > 0;
      if (totalUsed > 0) {
        const scY = 0.32 + totalFillRatio * 0.95;
        const scXZ = 0.68 + totalFillRatio * 0.36;
        this.handcartCargo.scale.set(scXZ, scY, scXZ);
        this.handcartCargo.position.y = 0.44 + totalFillRatio * 0.24;
      }
    }

    this.motorCartGroup.visible = hasMotorCart;
    if (hasMotorCart) {
      this.motorCartCargo.visible = totalUsed > 0;
      if (totalUsed > 0) {
        const scY = 0.32 + totalFillRatio * 1.05;
        const scXZ = 0.72 + totalFillRatio * 0.36;
        this.motorCartCargo.scale.set(scXZ, scY, scXZ);
        this.motorCartCargo.position.y = 0.54 + totalFillRatio * 0.28;
      }
    }

    // Physical carriedCargo mesh (bale/drum/sack visibly hoisted on shoulder or inside vehicle bed!)
    const cargo = state.player.carriedCargo;
    if (cargo && cargo.kg > 0.01) {
      const matDef = MATERIAL_BY_ID[cargo.materialId];
      if (matDef) {
        this.carriedCargoMat.color.set(matDef.colorHex);
      }
      const scaleMult = Math.min(1.45, Math.max(0.75, 0.75 + cargo.kg / 60));
      this.carriedCargoMesh.scale.set(scaleMult, scaleMult, scaleMult);
      if (hasDumpTruck) {
        this.carriedCargoMesh.position.set(0, 1.35, -1.25);
        this.carriedCargoMesh.rotation.set(0, 0, 0);
      } else if (hasPickup) {
        this.carriedCargoMesh.position.set(0, 1.05, -1.25);
        this.carriedCargoMesh.rotation.set(0, 0, 0);
      } else if (hasMotorCart) {
        this.carriedCargoMesh.position.set(0, 0.85, -1.55);
        this.carriedCargoMesh.rotation.set(0, 0, 0);
      } else if (hasCargoBike) {
        this.carriedCargoMesh.position.set(0, 0.82, 0.88);
        this.carriedCargoMesh.rotation.set(0, 0, 0);
      } else if (hasHandcart) {
        this.carriedCargoMesh.position.set(0, 0.76, -1.42);
        this.carriedCargoMesh.rotation.set(0, 0, 0);
      } else {
        // Bare-handed "nguli": hoisted high on right shoulder with slight wobble
        const wobble = Math.sin(this.walkPhase * 1.4) * 0.05;
        this.carriedCargoMesh.position.set(0.28, 1.52, -0.05);
        this.carriedCargoMesh.rotation.set(wobble, 0.15, wobble * 1.4);
      }
      this.carriedCargoMesh.visible = true;
    } else {
      this.carriedCargoMesh.visible = false;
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
