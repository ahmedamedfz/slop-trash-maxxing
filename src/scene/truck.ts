import * as THREE from 'three';
import type { TruckState } from '../sim/types';

// Preallocated scratch vectors for zero-allocation spline animation
const _p0 = new THREE.Vector3(-20.5, 0, 26);
const _p1 = new THREE.Vector3(-20.5, 0, 4);
const _p2 = new THREE.Vector3(-15.5, 0, -6.8);
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export class OrangeGarbageTruck {
  public readonly group = new THREE.Group();
  private readonly bedPivot = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private maxAnimDuration = 8;
  private lastArrivalCount = -1;
  private dumpBurstTriggeredForArrival = -1;

  constructor() {
    this.group.name = 'DKIOrangeTruck';
    this.group.visible = false;
    this.buildTruckMesh();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildTruckMesh(): void {
    const orangeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#FF6B1A', // Iconic vibrant DKI Jakarta Orange
        roughness: 0.38,
        metalness: 0.25,
      }),
    );
    const darkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.75,
        metalness: 0.2,
      }),
    );
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#38bdf8',
        roughness: 0.12,
        metalness: 0.75,
      }),
    );
    const stripeMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.45,
      }),
    );

    // Chassis frame
    const chassisGeo = this.trackGeo(new THREE.BoxGeometry(2.3, 0.45, 6.2));
    const chassis = new THREE.Mesh(chassisGeo, darkMat);
    chassis.position.set(0, 0.75, 0);
    chassis.castShadow = true;
    this.group.add(chassis);

    // Front Cab (+Z is forward)
    const cabGeo = this.trackGeo(new THREE.BoxGeometry(2.35, 1.9, 1.9));
    const cab = new THREE.Mesh(cabGeo, orangeMat);
    cab.position.set(0, 1.85, 2.25);
    cab.castShadow = true;
    this.group.add(cab);

    // Windshield
    const windGeo = this.trackGeo(new THREE.BoxGeometry(2.05, 0.85, 0.12));
    const windshield = new THREE.Mesh(windGeo, glassMat);
    windshield.position.set(0, 2.15, 3.18);
    this.group.add(windshield);

    // Tilting rear compactor bed (pivots around rear axle at z = -2.6, y = 1.0)
    this.bedPivot.position.set(0, 1.0, -2.6);
    const bedGeo = this.trackGeo(new THREE.BoxGeometry(2.45, 2.15, 4.1));
    const bed = new THREE.Mesh(bedGeo, orangeMat);
    bed.position.set(0, 1.1, 1.9);
    bed.castShadow = true;
    this.bedPivot.add(bed);

    // Crisp white DKI side stripe on compactor bed
    const stripeGeo = this.trackGeo(new THREE.BoxGeometry(2.5, 0.34, 3.6));
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.set(0, 1.25, 1.9);
    this.bedPivot.add(stripe);
    this.group.add(this.bedPivot);

    // 6 wheels as a single InstancedMesh (1 draw call!)
    const wheelGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.38, 12));
    wheelGeo.rotateZ(Math.PI / 2);
    const wheels = new THREE.InstancedMesh(wheelGeo, darkMat, 6);
    const dummy = new THREE.Object3D();
    const coords: Array<[number, number, number]> = [
      [-1.22, 0.55, 2.1],
      [1.22, 0.55, 2.1],
      [-1.22, 0.55, -0.8],
      [1.22, 0.55, -0.8],
      [-1.22, 0.55, -2.1],
      [1.22, 0.55, -2.1],
    ];
    for (let i = 0; i < coords.length; i++) {
      dummy.position.set(coords[i][0], coords[i][1], coords[i][2]);
      dummy.updateMatrix();
      wheels.setMatrixAt(i, dummy.matrix);
    }
    wheels.castShadow = true;
    this.group.add(wheels);
  }

  /**
   * Evaluates quadratic Bezier along west road spline (zero allocations).
   */
  private evalRoadPoint(t: number, out: THREE.Vector3): THREE.Vector3 {
    const u = 1 - t;
    out.set(
      u * u * _p0.x + 2 * u * t * _p1.x + t * t * _p2.x,
      0,
      u * u * _p0.z + 2 * u * t * _p1.z + t * t * _p2.z,
    );
    return out;
  }

  /**
   * Updates truck animation along the west road spline based on state.truck.
   * Fires onDumpBurst(x, z) once per arrival when bed tips.
   */
  public update(truck: TruckState, onDumpBurst?: (x: number, z: number) => void): void {
    if (truck.activeAnimationSec <= 0) {
      this.group.visible = false;
      this.bedPivot.rotation.x = 0;
      return;
    }

    this.group.visible = true;

    if (truck.arrivalCount !== this.lastArrivalCount) {
      this.lastArrivalCount = truck.arrivalCount;
      this.maxAnimDuration = Math.max(truck.activeAnimationSec, 6);
    } else if (truck.activeAnimationSec > this.maxAnimDuration) {
      this.maxAnimDuration = truck.activeAnimationSec;
    }

    const progress = 1 - Math.max(0, Math.min(1, truck.activeAnimationSec / this.maxAnimDuration));

    let roadT = 0;
    let tipAngle = 0;
    let reversing = false;

    if (progress < 0.34) {
      // Drive in from south-west road to mountain dumping edge
      roadT = smoothstep(progress / 0.34);
    } else if (progress < 0.48) {
      // Raise compactor bed
      roadT = 1;
      tipAngle = smoothstep((progress - 0.34) / 0.14) * 0.62;
    } else if (progress < 0.64) {
      // Hold tipped bed & trigger debris particle burst once
      roadT = 1;
      tipAngle = 0.62;
      if (this.dumpBurstTriggeredForArrival !== truck.arrivalCount) {
        this.dumpBurstTriggeredForArrival = truck.arrivalCount;
        if (onDumpBurst) {
          onDumpBurst(_p2.x + 2.5, _p2.z - 1.2);
        }
      }
    } else if (progress < 0.74) {
      // Lower compactor bed
      roadT = 1;
      tipAngle = (1 - smoothstep((progress - 0.64) / 0.1)) * 0.62;
    } else {
      // Drive out back along west road
      roadT = 1 - smoothstep((progress - 0.74) / 0.26);
      reversing = true;
    }

    this.evalRoadPoint(roadT, _pos);
    const lookT = reversing ? Math.max(0, roadT - 0.04) : Math.min(1, roadT + 0.04);
    this.evalRoadPoint(lookT, _look);

    this.group.position.copy(_pos);
    if (_look.distanceToSquared(_pos) > 0.0001) {
      this.group.lookAt(_look.x, 0, _look.z);
      // When stopped at dumping edge, face slightly south-west so rear bed points at mountain
      if (reversing) {
        this.group.rotateY(0);
      }
    }

    // Negative X rotation lifts front of bed up & tips rear toward -Z
    this.bedPivot.rotation.x = -tipAngle;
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
