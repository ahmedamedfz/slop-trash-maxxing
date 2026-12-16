import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TruckState } from '../sim/types';

// Preallocated scratch vectors for zero-allocation cubic Bezier spline along the TPST Haul Road:
// Enters from West Cikiwul Entrance (-108, 10), passes through the Main Entrance Weighbridge (-78, 6),
// curves NE onto the ZONA 1 Haul Road spur, and dumps right onto ZONA 1 (-58, -14).
const _p0 = new THREE.Vector3(-108.0, 0, 10.0);
const _p1 = new THREE.Vector3(-88.0, 0, 8.5);
const _p2 = new THREE.Vector3(-73.0, 0, 4.5);
const _p3 = new THREE.Vector3(-58.0, 0, -14.0);
const _pos = new THREE.Vector3();
const _look = new THREE.Vector3();
const _tmpCol = new THREE.Color();

const DUMP_EDGE_X = -58.0;
const DUMP_EDGE_Z = -14.0;

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function mergeTruckParts(
  parts: Array<{
    geo: THREE.BufferGeometry;
    color: string;
    px?: number;
    py?: number;
    pz?: number;
    rx?: number;
    ry?: number;
    rz?: number;
  }>,
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    part.geo.dispose();

    e.set(part.rx ?? 0, part.ry ?? 0, part.rz ?? 0);
    q.setFromEuler(e);
    p.set(part.px ?? 0, part.py ?? 0, part.pz ?? 0);
    mat.compose(p, q, s);
    g.applyMatrix4(mat);

    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const vCount = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vCount * 2), 2));
    }

    _tmpCol.set(part.color);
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
    throw new Error('Failed to merge truck geometry');
  }
  return merged;
}

export class OrangeGarbageTruck {
  public readonly group = new THREE.Group();
  private readonly bedPivot = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private headlightMat!: THREE.MeshStandardMaterial;
  private headlightConeMat!: THREE.MeshBasicMaterial;
  private headlightConesMesh!: THREE.Mesh;

  private maxAnimDuration = 8;
  private lastArrivalCount = -1;
  private tippingTriggeredForArrival = -1;
  private dumpBurstTriggeredForArrival = -1;

  /**
   * Optional hook fired once per arrival right as the rear compactor bed tilts open,
   * triggering the real 7-ton (~2,000+ object) trash cascade into PhysicalPileStore.
   */
  public onStartTipping?: (dumpX: number, dumpZ: number) => void;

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
    // 1. Merged chassis + iconic DKI orange cab + tinted windshield + bumper (1 draw call!)
    const cabBodyGeo = this.trackGeo(
      mergeTruckParts([
        // Chassis frame
        { geo: new THREE.BoxGeometry(2.3, 0.45, 6.2), color: '#1e293b', py: 0.75 },
        // Front Cab (+Z is forward)
        { geo: new THREE.BoxGeometry(2.35, 1.9, 1.9), color: '#FF6B1A', py: 1.85, pz: 2.25 },
        // Windshield
        { geo: new THREE.BoxGeometry(2.05, 0.85, 0.12), color: '#38bdf8', py: 2.15, pz: 3.18 },
        // Front grill bar
        { geo: new THREE.BoxGeometry(1.75, 0.34, 0.1), color: '#334155', py: 1.32, pz: 3.22 },
      ]),
    );
    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.28,
      }),
    );
    const cabBody = new THREE.Mesh(cabBodyGeo, bodyMat);
    cabBody.castShadow = true;
    this.group.add(cabBody);

    // 2. Tilting rear compactor bed + crisp white DKI side stripe merged (1 draw call!)
    this.bedPivot.position.set(0, 1.0, -2.6);
    const bedGeo = this.trackGeo(
      mergeTruckParts([
        { geo: new THREE.BoxGeometry(2.45, 2.15, 4.1), color: '#FF6B1A', py: 1.1, pz: 1.9 },
        { geo: new THREE.BoxGeometry(2.5, 0.34, 3.6), color: '#f8fafc', py: 1.25, pz: 1.9 },
      ]),
    );
    const bed = new THREE.Mesh(bedGeo, bodyMat);
    bed.castShadow = true;
    this.bedPivot.add(bed);
    this.group.add(this.bedPivot);

    // 3. 6 wheels as a single InstancedMesh (1 draw call!)
    const darkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.78,
        metalness: 0.18,
      }),
    );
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

    // 4. Two glowing front headlight lenses merged into 1 draw call
    const headlightsGeo = this.trackGeo(
      mergeTruckParts([
        { geo: new THREE.BoxGeometry(0.36, 0.22, 0.12), color: '#fef9c3', px: -0.82, py: 1.26, pz: 3.21 },
        { geo: new THREE.BoxGeometry(0.36, 0.22, 0.12), color: '#fef9c3', px: 0.82, py: 1.26, pz: 3.21 },
      ]),
    );
    this.headlightMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fef9c3',
        emissive: '#fde047',
        emissiveIntensity: 0.25,
        roughness: 0.2,
      }),
    );
    const headlightsMesh = new THREE.Mesh(headlightsGeo, this.headlightMat);
    this.group.add(headlightsMesh);

    // 5. Two warm volumetric headlight cones merged into 1 draw call (visible only at dusk/night)
    const conesGeo = this.trackGeo(
      mergeTruckParts([
        {
          geo: new THREE.ConeGeometry(1.15, 5.2, 12, 1, true),
          color: '#fef08a',
          px: -0.82,
          py: 1.05,
          pz: 5.82,
          rx: -Math.PI / 2 - 0.08,
        },
        {
          geo: new THREE.ConeGeometry(1.15, 5.2, 12, 1, true),
          color: '#fef08a',
          px: 0.82,
          py: 1.05,
          pz: 5.82,
          rx: -Math.PI / 2 - 0.08,
        },
      ]),
    );
    this.headlightConeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.headlightConesMesh = new THREE.Mesh(conesGeo, this.headlightConeMat);
    this.headlightConesMesh.visible = false;
    this.group.add(this.headlightConesMesh);
  }

  /**
   * Evaluates cubic Bezier along SW Cikiwul Access Road -> West Main Entrance Weighbridge -> ZONA 1 dump edge.
   */
  private evalRoadPoint(t: number, out: THREE.Vector3): THREE.Vector3 {
    const u = 1 - t;
    const u2 = u * u;
    const u3 = u2 * u;
    const t2 = t * t;
    const t3 = t2 * t;
    out.set(
      u3 * _p0.x + 3 * u2 * t * _p1.x + 3 * u * t2 * _p2.x + t3 * _p3.x,
      0,
      u3 * _p0.z + 3 * u2 * t * _p1.z + 3 * u * t2 * _p2.z + t3 * _p3.z,
    );
    return out;
  }

  /**
   * Updates truck animation along the Curved Haul Road based on state.truck & nightFactor (0..1).
   * Fires `onStartTipping(dumpX, dumpZ)` once per arrival right as the rear bed tilts open,
   * and `onDumpBurst(x, z)` once at peak tilt for dust/particle VFX.
   */
  public update(
    truck: TruckState,
    onDumpBurst?: (x: number, z: number) => void,
    onStartTipping?: (dumpX: number, dumpZ: number) => void,
    nightFactor = 0,
  ): void {
    // Update glowing headlights & warm volumetric cones for night operations
    const clampedNight = Math.max(0, Math.min(1, nightFactor));
    this.headlightMat.emissiveIntensity = 0.25 + clampedNight * 2.6;
    const showCones = clampedNight > 0.05;
    this.headlightConesMesh.visible = showCones;
    if (showCones) {
      this.headlightConeMat.opacity = clampedNight * 0.24;
    }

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

    if (progress < 0.3) {
      // Drive in from West Main Entrance Weighbridge along the Haul Road to ZONA 1
      roadT = smoothstep(progress / 0.3);
    } else if (progress < 0.44) {
      // Smoothly tilt rear compactor bed open
      roadT = 1;
      tipAngle = smoothstep((progress - 0.3) / 0.14) * 0.68;

      if (progress >= 0.34 && this.tippingTriggeredForArrival !== truck.arrivalCount) {
        this.tippingTriggeredForArrival = truck.arrivalCount;
        const tippingCb = onStartTipping ?? this.onStartTipping;
        if (tippingCb) {
          tippingCb(DUMP_EDGE_X, DUMP_EDGE_Z);
        }
      }
    } else if (progress < 0.68) {
      // Hold bed tilted while thousands of real trash objects pour out
      roadT = 1;
      tipAngle = 0.68;

      if (this.tippingTriggeredForArrival !== truck.arrivalCount) {
        this.tippingTriggeredForArrival = truck.arrivalCount;
        const tippingCb = onStartTipping ?? this.onStartTipping;
        if (tippingCb) {
          tippingCb(DUMP_EDGE_X, DUMP_EDGE_Z);
        }
      }

      if (this.dumpBurstTriggeredForArrival !== truck.arrivalCount) {
        this.dumpBurstTriggeredForArrival = truck.arrivalCount;
        if (onDumpBurst) {
          onDumpBurst(DUMP_EDGE_X, DUMP_EDGE_Z);
        }
      }
    } else if (progress < 0.78) {
      // Lower compactor bed smoothly
      roadT = 1;
      tipAngle = (1 - smoothstep((progress - 0.68) / 0.1)) * 0.68;
    } else {
      // Drive back out through the Weighbridge exit
      roadT = 1 - smoothstep((progress - 0.78) / 0.22);
      reversing = true;
    }

    this.evalRoadPoint(roadT, _pos);
    const lookT = reversing ? Math.max(0, roadT - 0.04) : Math.min(1, roadT + 0.04);
    this.evalRoadPoint(lookT, _look);

    this.group.position.copy(_pos);
    if (_look.distanceToSquared(_pos) > 0.0001) {
      this.group.lookAt(_look.x, 0, _look.z);
    }

    // Negative X rotation lifts front of bed up & tips rear open toward ZONA 1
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
