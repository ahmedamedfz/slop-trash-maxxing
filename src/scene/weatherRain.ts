import * as THREE from 'three';

const RAIN_DROP_COUNT = 260;
const RAIN_SPAN_X = 52;
const RAIN_SPAN_Z = 52;
const RAIN_TOP_Y = 26;
const RAIN_FALL_SPEED = 24;
const RAIN_STREAK_LEN = 1.6;

/**
 * Lightweight Bekasi Heavy Rain effect.
 * Costs 0 draw calls when dry, exactly +1 draw call when raining (`LineSegments`).
 * Zero per-frame heap allocations (preallocated Float32Array).
 */
export class RainEffectManager {
  public readonly lines: THREE.LineSegments;
  private readonly positions: Float32Array;
  private readonly baseOffsets: Float32Array;
  private readonly heights: Float32Array;
  private active = false;

  constructor() {
    this.positions = new Float32Array(RAIN_DROP_COUNT * 2 * 3);
    this.baseOffsets = new Float32Array(RAIN_DROP_COUNT * 2);
    this.heights = new Float32Array(RAIN_DROP_COUNT);

    for (let i = 0; i < RAIN_DROP_COUNT; i++) {
      // Deterministic pseudo-random scatter
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 24634.6345;
      const s3 = Math.sin(i * 45.164) * 19532.1234;
      const r1 = s1 - Math.floor(s1);
      const r2 = s2 - Math.floor(s2);
      const r3 = s3 - Math.floor(s3);
      this.baseOffsets[i * 2] = (r1 - 0.5) * RAIN_SPAN_X;
      this.baseOffsets[i * 2 + 1] = (r2 - 0.5) * RAIN_SPAN_Z;
      this.heights[i] = r3 * RAIN_TOP_Y;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const material = new THREE.LineBasicMaterial({
      color: 0xcbe4ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    this.lines = new THREE.LineSegments(geometry, material);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.lines.renderOrder = 10;
  }

  public setActive(active: boolean): void {
    this.active = active;
    this.lines.visible = active;
  }

  public isActive(): boolean {
    return this.active;
  }

  public update(dtSec: number, centerX: number, centerY: number, centerZ: number): void {
    if (!this.active) return;
    const drop = Math.max(0, dtSec) * RAIN_FALL_SPEED;
    const pos = this.positions;

    for (let i = 0; i < RAIN_DROP_COUNT; i++) {
      let y = this.heights[i] - drop;
      if (y < 0) y += RAIN_TOP_Y;
      this.heights[i] = y;

      const x = centerX + this.baseOffsets[i * 2];
      const z = centerZ + this.baseOffsets[i * 2 + 1];
      const base = i * 6;
      const worldY = centerY + y;

      pos[base] = x;
      pos[base + 1] = worldY;
      pos[base + 2] = z;
      pos[base + 3] = x - 0.22;
      pos[base + 4] = worldY - RAIN_STREAK_LEN;
      pos[base + 5] = z + 0.1;
    }

    const attr = this.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
  }
}
