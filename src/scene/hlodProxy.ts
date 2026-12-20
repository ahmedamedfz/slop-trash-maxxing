import * as THREE from 'three';
import {
  computeSmoothHlodY,
  DepletableHeightfield,
  HLOD_HIDDEN_Y,
} from '../sim/heightfield';
import { FIVE_ZONES_1600M } from '../sim/worldLayout';
import type { ProceduralTextureSet } from './textures';

/** 96×96 quads (~4.7–5.4m per quad matching the 4m heightfield; 9,409 verts < 65,535 Uint16Array limit). */
const GRID_SEGS = 96;
const ELLIPSE_PAD = 1.18;

interface ZoneProxyEntry {
  zoneIdx: number;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  posAttr: THREE.BufferAttribute;
  colorAttr: THREE.BufferAttribute;
  positions: Float32Array;
  colors: Float32Array;
  worldX: Float32Array;
  worldZ: Float32Array;
  isBorder: Uint8Array;
  peakHeight: number;
}

/**
 * Dynamic, depletable 5-zone HLOD Proxy Manager reading directly from `DepletableHeightfield`.
 * - Zero bump/normal texture taps (vertex colors + single albedo map only).
 * - Rebuilds vertex positions/colors/normals ONLY when a zone's dirty flag is set (throttled to
 *   max 1 dirty zone/frame during live gameplay; immediate on initial load).
 * - Uses smoothstep ramp across 0..0.55m (`computeSmoothHlodY`) so mounds blend smoothly into y=0
 *   with zero cliff/snap, and hides fully depleted zones (0 draw calls!).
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
      metalness: 0.05,
      side: THREE.FrontSide,
    });

    const stride = GRID_SEGS + 1;
    const vertCount = stride * stride;
    const indexCount = GRID_SEGS * GRID_SEGS * 6;
    // Shared immutable index buffer across all 5 zone meshes (fits safely in Uint16Array: 9,409 verts)
    const sharedIndices = new Uint16Array(indexCount);
    let ptr = 0;
    for (let iz = 0; iz < GRID_SEGS; iz++) {
      for (let ix = 0; ix < GRID_SEGS; ix++) {
        const i00 = iz * stride + ix;
        const i10 = i00 + 1;
        const i01 = i00 + stride;
        const i11 = i01 + 1;
        sharedIndices[ptr++] = i00;
        sharedIndices[ptr++] = i01;
        sharedIndices[ptr++] = i10;
        sharedIndices[ptr++] = i10;
        sharedIndices[ptr++] = i01;
        sharedIndices[ptr++] = i11;
      }
    }
    const sharedIndexAttr = new THREE.BufferAttribute(sharedIndices, 1);

    for (let zIdx = 0; zIdx < FIVE_ZONES_1600M.length; zIdx++) {
      const zone = FIVE_ZONES_1600M[zIdx];
      const positions = new Float32Array(vertCount * 3);
      const uvs = new Float32Array(vertCount * 2);
      const colors = new Float32Array(vertCount * 3);
      const worldX = new Float32Array(vertCount);
      const worldZ = new Float32Array(vertCount);
      const isBorder = new Uint8Array(vertCount);

      const cosR = Math.cos(zone.rotY);
      const sinR = Math.sin(zone.rotY);
      // Extend ZONA 1 south span to wrap its active front spill toe seamlessly
      const southPad = zIdx === 0 ? 1.48 : ELLIPSE_PAD;

      for (let iz = 0; iz <= GRID_SEGS; iz++) {
        const vNorm = iz / GRID_SEGS;
        const vCentered = vNorm * 2 - 1;
        const lz = vCentered < 0 ? vCentered * zone.rz * ELLIPSE_PAD : vCentered * zone.rz * southPad;

        for (let ix = 0; ix <= GRID_SEGS; ix++) {
          const uNorm = ix / GRID_SEGS;
          const uCentered = uNorm * 2 - 1;
          const lx = uCentered * zone.rx * ELLIPSE_PAD;

          const wx = zone.cx + lx * cosR + lz * sinR;
          const wz = zone.cz - lx * sinR + lz * cosR;
          const vi = iz * stride + ix;

          worldX[vi] = wx;
          worldZ[vi] = wz;
          isBorder[vi] = ix === 0 || ix === GRID_SEGS || iz === 0 || iz === GRID_SEGS ? 1 : 0;

          positions[vi * 3] = wx;
          positions[vi * 3 + 1] = HLOD_HIDDEN_Y;
          positions[vi * 3 + 2] = wz;

          uvs[vi * 2] = uNorm * 2;
          uvs[vi * 2 + 1] = vNorm * 2;

          colors[vi * 3] = 1;
          colors[vi * 3 + 1] = 1;
          colors[vi * 3 + 2] = 1;
        }
      }

      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(positions, 3);
      const colorAttr = new THREE.BufferAttribute(colors, 3);
      geo.setAttribute('position', posAttr);
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setAttribute('color', colorAttr);
      geo.setIndex(sharedIndexAttr);

      const mesh = new THREE.Mesh(geo, this.sharedMaterial);
      mesh.name = `HlodProxy_${zone.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      mesh.visible = false;
      this.group.add(mesh);

      this.entries.push({
        zoneIdx: zIdx,
        mesh,
        geometry: geo,
        posAttr,
        colorAttr,
        positions,
        colors,
        worldX,
        worldZ,
        isBorder,
        peakHeight: zone.peakHeight,
      });
    }
  }

  private rebuildZone(entry: ZoneProxyEntry, heightfield: DepletableHeightfield): void {
    const vertCount = entry.worldX.length;
    const invPeak = 1 / Math.max(1, entry.peakHeight);
    let anyVisibleAboveGround = false;

    for (let vi = 0; vi < vertCount; vi++) {
      const wx = entry.worldX[vi];
      const wz = entry.worldZ[vi];
      const rawH = entry.isBorder[vi] === 1 ? 0 : heightfield.getHeightAt(wx, wz);

      // Verify ownership near zone seam so adjacent zones never steal each other's mass peaks
      const cellIdx = heightfield.worldToCellIdx(wx, wz);
      const cellZone = heightfield.zoneMask[cellIdx];
      const effectiveH =
        rawH > 0 && (cellZone === entry.zoneIdx || cellZone === -1) ? rawH : 0;

      const wy = computeSmoothHlodY(effectiveH);
      entry.positions[vi * 3 + 1] = wy;
      if (wy > 0.02) {
        anyVisibleAboveGround = true;
      }

      const hFrac = Math.max(0, Math.min(1, effectiveH * invPeak));
      // Organic multi-octave domain-warped shading (no repeating polka-dot grid from aerial!)
      const warpX = wx + Math.sin(wz * 0.023 + entry.zoneIdx * 1.1) * 18 + Math.cos(wx * 0.017) * 12;
      const warpZ = wz + Math.cos(wx * 0.021 - entry.zoneIdx * 0.8) * 18 + Math.sin(wz * 0.015) * 12;
      const macro =
        Math.sin(warpX * 0.037 + 0.9) * Math.cos(warpZ * 0.041 - 0.5) * 0.55 +
        Math.sin(warpX * 0.079 - warpZ * 0.063 + 2.3) * 0.3 +
        Math.cos(warpX * 0.14 + warpZ * 0.11 + 1.1) * 0.15;
      const moisture = Math.sin(warpX * 0.019 - warpZ * 0.027 + entry.zoneIdx * 2.4);
      const terrace = Math.sin(hFrac * Math.PI * 10.0) * 0.045;
      const baseShade = 0.74 + Math.pow(hFrac, 0.75) * 0.28 + macro * 0.09 + terrace;

      // Subtle warm compacted waste palette (earthy tan/ochre/olive/slate-blue flecks without pastel circles)
      let tr = 1.0 + moisture * 0.06;
      let tg = 0.97 + macro * 0.05;
      let tb = 0.92 - moisture * 0.05;
      if (macro > 0.42) {
        tr *= 0.9;
        tg *= 0.99;
        tb *= 1.12;
      } else if (macro < -0.42) {
        tr *= 1.09;
        tg *= 0.94;
        tb *= 0.86;
      }
      entry.colors[vi * 3] = Math.max(0.48, Math.min(1.22, baseShade * tr));
      entry.colors[vi * 3 + 1] = Math.max(0.48, Math.min(1.2, baseShade * tg));
      entry.colors[vi * 3 + 2] = Math.max(0.44, Math.min(1.18, baseShade * tb));
    }

    entry.mesh.visible = anyVisibleAboveGround;
    entry.posAttr.needsUpdate = true;
    entry.colorAttr.needsUpdate = true;
    entry.geometry.computeVertexNormals();
    entry.geometry.computeBoundingSphere();
  }

  /**
   * Updates any dirty HLOD zones from the live DepletableHeightfield.
   * Returns `{ rebuiltAny, rebuiltZona1 }` so GameScene can invalidate shadow map and sync E-Waste teasers.
   */
  public syncFromHeightfield(
    heightfield: DepletableHeightfield,
    rebuildAllImmediate = false,
  ): { rebuiltAny: boolean; rebuiltZona1: boolean } {
    let rebuiltAny = false;
    let rebuiltZona1 = false;
    let rebuiltCount = 0;

    for (let i = 0; i < this.entries.length; i++) {
      if (!rebuildAllImmediate && rebuiltCount >= 1) break;
      if (heightfield.consumeDirtyZone(i)) {
        this.rebuildZone(this.entries[i], heightfield);
        rebuiltAny = true;
        rebuiltCount++;
        if (i === 0) rebuiltZona1 = true;
      }
    }

    return { rebuiltAny, rebuiltZona1 };
  }

  public dispose(): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i].geometry.dispose();
    }
    this.sharedMaterial.dispose();
  }
}
