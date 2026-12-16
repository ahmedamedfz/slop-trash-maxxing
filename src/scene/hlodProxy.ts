import * as THREE from 'three';
import { FIVE_ZONES_1600M, sampleZoneElevation } from '../sim/pileStore';
import type { ProceduralTextureSet } from './textures';

const GRID_SEGS = 32;
const ELLIPSE_PAD = 1.18;
const SKIRT_Y = -0.5;
const RECESSED_CORE_Y = -1.6;

interface ZoneProxyEntry {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  cx: number;
  cz: number;
  avgRadius: number;
}

/**
 * HLOD (Hierarchical Level of Detail) Proxy Manager for the 1.6 km × 1.1 km TPST Bantar Gebang world.
 * Builds 5 low-poly textured mountain proxy meshes (ZONA 1..5, 1 draw call per zone = 5 draw calls total)
 * displaced directly from `sampleZoneElevation(x, z)`:
 * - In `?cam=aerial` (when HLOD is enabled): all 5 proxies render at full height (0 small 3D objects needed).
 * - Beyond `proxyRadius` (> 500m): proxy renders at full height (`y = 0`) while 0 small 3D objects are drawn.
 * - Within `proxyRadius` (<= 500m): proxy sits gently recessed (`y = -1.6m` inside `detailRadius`, smoothly ramping
 *   to `0m` at `proxyRadius`) as a solid interior core beneath the real 3D instanced trash, preventing hollow gaps
 *   or popping when walking closer.
 */
export class HlodZoneProxyManager {
  public readonly group = new THREE.Group();
  private readonly entries: ZoneProxyEntry[] = [];
  private readonly sharedMaterial: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextureSet) {
    this.group.name = 'HlodZoneProxyManager';

    this.sharedMaterial = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.hlodTrashAlbedo,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.06,
      side: THREE.FrontSide,
    });

    for (let zIdx = 0; zIdx < FIVE_ZONES_1600M.length; zIdx++) {
      const zone = FIVE_ZONES_1600M[zIdx];
      const geo = this.buildZoneProxyGeometry(
        zIdx,
        zone.cx,
        zone.cz,
        zone.rx,
        zone.rz,
        zone.peakHeight,
        zone.rotY,
      );

      const mesh = new THREE.Mesh(geo, this.sharedMaterial);
      mesh.name = `HlodProxy_${zone.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      this.group.add(mesh);

      this.entries.push({
        mesh,
        geometry: geo,
        cx: zone.cx,
        cz: zone.cz,
        avgRadius: (zone.rx + zone.rz) * 0.5,
      });
    }
  }

  private buildZoneProxyGeometry(
    zIdx: number,
    cx: number,
    cz: number,
    rx: number,
    rz: number,
    peakHeight: number,
    rotY: number,
  ): THREE.BufferGeometry {
    const stride = GRID_SEGS + 1;
    const vertCount = stride * stride;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 3);

    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const invPeak = 1 / Math.max(1, peakHeight);
    // Extend ZONA 1's +Z grid span slightly so its active front spill toe (-430, -65) is also wrapped seamlessly
    const southPad = zIdx === 0 ? 1.48 : ELLIPSE_PAD;

    for (let iz = 0; iz <= GRID_SEGS; iz++) {
      const vNorm = iz / GRID_SEGS; // 0..1
      const vCentered = vNorm * 2 - 1; // -1..1
      const lz = vCentered < 0 ? vCentered * rz * ELLIPSE_PAD : vCentered * rz * southPad;

      for (let ix = 0; ix <= GRID_SEGS; ix++) {
        const uNorm = ix / GRID_SEGS; // 0..1
        const uCentered = uNorm * 2 - 1; // -1..1
        const lx = uCentered * rx * ELLIPSE_PAD;

        // Rotate local offset into world XZ (det = +1, preserves +Y CCW winding)
        const wx = cx + lx * cosR + lz * sinR;
        const wz = cz - lx * sinR + lz * cosR;

        const isBorder = ix === 0 || ix === GRID_SEGS || iz === 0 || iz === GRID_SEGS;

        let wy = SKIRT_Y;
        if (!isBorder) {
          const sample = sampleZoneElevation(wx, wz);
          if (sample.height > 0.08 && sample.zoneIdx === zIdx) {
            wy = sample.height;
          }
        }

        const vi = iz * stride + ix;
        positions[vi * 3] = wx;
        positions[vi * 3 + 1] = wy;
        positions[vi * 3 + 2] = wz;

        uvs[vi * 2] = uNorm;
        uvs[vi * 2 + 1] = vNorm;

        // Subtle elevation shading: darker compacted base -> vibrant sunlit upper slopes
        const hFrac = Math.max(0, Math.min(1, wy * invPeak));
        const noise =
          Math.sin(wx * 0.09 + wz * 0.07) * 0.04 + Math.cos(wx * 0.04 - wz * 0.11) * 0.03;
        const baseShade = 0.72 + Math.pow(hFrac, 0.72) * 0.32 + noise;
        // Low-frequency vibrant waste-patch tint (PET blue / organic green / cardboard orange / sachet magenta)
        // so the mipmapped mosaic never averages out to flat grey when seen from far away or from aerial view.
        const pA = Math.sin(wx * 0.045 + 1.3) * Math.cos(wz * 0.052 - 0.7);
        const pB = Math.sin(wx * 0.031 - wz * 0.038 + 2.1);
        let tr = 1.0;
        let tg = 1.0;
        let tb = 1.0;
        if (pA > 0.35) {
          tr = 0.62; tg = 0.9; tb = 1.32; // PET blue patch
        } else if (pA < -0.4) {
          tr = 0.72; tg = 1.22; tb = 0.7; // organic green patch
        } else if (pB > 0.55) {
          tr = 1.3; tg = 0.95; tb = 0.62; // cardboard / orange patch
        } else if (pB < -0.62) {
          tr = 1.25; tg = 0.7; tb = 0.98; // sachet magenta patch
        }
        const r = Math.max(0.45, Math.min(1.35, baseShade * (0.98 + hFrac * 0.06) * tr));
        const g = Math.max(0.45, Math.min(1.35, baseShade * (0.95 + hFrac * 0.06) * tg));
        const b = Math.max(0.42, Math.min(1.35, baseShade * (0.9 + hFrac * 0.08) * tb));

        colors[vi * 3] = r;
        colors[vi * 3 + 1] = g;
        colors[vi * 3 + 2] = b;
      }
    }

    const indexCount = GRID_SEGS * GRID_SEGS * 6;
    const indices = new Uint16Array(indexCount);
    let ptr = 0;
    for (let iz = 0; iz < GRID_SEGS; iz++) {
      for (let ix = 0; ix < GRID_SEGS; ix++) {
        const i00 = iz * stride + ix;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;

        // Strictly CCW facing +Y
        indices[ptr++] = i00;
        indices[ptr++] = i01;
        indices[ptr++] = i10;

        indices[ptr++] = i10;
        indices[ptr++] = i01;
        indices[ptr++] = i11;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  /**
   * Updates visibility and vertical core recess for all 5 HLOD zone proxies. Zero per-frame allocations.
   */
  public update(
    camX: number,
    camZ: number,
    enableHlod: boolean,
    detailRadius: number,
    proxyRadius: number,
    isAerialMode: boolean,
  ): void {
    const safeProxyRad = Math.max(detailRadius + 1, proxyRadius);
    const invTransitionSpan = 1 / Math.max(1, safeProxyRad - detailRadius);

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (!enableHlod) {
        entry.mesh.visible = false;
        continue;
      }

      entry.mesh.visible = true;
      if (isAerialMode) {
        entry.mesh.position.y = 0;
        continue;
      }

      const centerDist = Math.hypot(entry.cx - camX, entry.cz - camZ);
      const edgeDist = Math.max(0, centerDist - entry.avgRadius);

      if (edgeDist > safeProxyRad) {
        entry.mesh.position.y = 0;
      } else if (edgeDist <= detailRadius) {
        entry.mesh.position.y = RECESSED_CORE_Y;
      } else {
        // Smoothly lift recessed core from -1.6m at detailRadius to 0m at proxyRadius
        const t = (edgeDist - detailRadius) * invTransitionSpan;
        entry.mesh.position.y = RECESSED_CORE_Y * (1 - t);
      }
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i].geometry.dispose();
    }
    this.sharedMaterial.dispose();
  }
}
