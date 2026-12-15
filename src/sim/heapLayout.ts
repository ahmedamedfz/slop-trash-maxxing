export interface TrashHeapDef {
  id: string;
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  height: number;
  dominantColor: string;
}

/**
 * Dense, overlapping layered trash mounds spilling out from the foot of
 * the Bantar Gebang mountain into the player's work zone.
 * Pure TypeScript math shared by both headless simulation and Three.js renderer.
 */
export const TRASH_HEAPS: readonly TrashHeapDef[] = [
  { id: 'heap_center_front', x: -0.5, z: -2.8, radiusX: 4.8, radiusZ: 3.1, height: 1.15, dominantColor: '#6f5c49' },
  { id: 'heap_left_front', x: -7.5, z: -3.2, radiusX: 4.6, radiusZ: 3.0, height: 1.35, dominantColor: '#5c5346' },
  { id: 'heap_right_front', x: 5.8, z: -3.0, radiusX: 4.2, radiusZ: 2.9, height: 1.2, dominantColor: '#635648' },
  { id: 'heap_mid_left', x: -11.5, z: -6.8, radiusX: 5.5, radiusZ: 3.8, height: 2.1, dominantColor: '#574c40' },
  { id: 'heap_mid_center', x: -3.8, z: -7.2, radiusX: 6.0, radiusZ: 4.0, height: 2.35, dominantColor: '#665645' },
  { id: 'heap_mid_right', x: 4.5, z: -7.0, radiusX: 5.4, radiusZ: 3.8, height: 2.05, dominantColor: '#5d5043' },
  { id: 'heap_dump_spill', x: -12.8, z: -1.8, radiusX: 3.6, radiusZ: 2.6, height: 1.05, dominantColor: '#725d49' },
  { id: 'heap_far_right', x: 10.5, z: -6.2, radiusX: 4.5, radiusZ: 3.4, height: 1.75, dominantColor: '#605244' },
  { id: 'heap_ridge_back', x: -1.0, z: -11.2, radiusX: 13.5, radiusZ: 4.2, height: 3.6, dominantColor: '#53473c' },
];

/**
 * Deterministic smooth mound elevation at world (x, z).
 * Used to perch interactive trash items and walk/stand heights naturally on top of heaps.
 */
export function getHeapSurfaceY(x: number, z: number): number {
  let maxY = 0;
  let sumBlend = 0;

  for (let i = 0; i < TRASH_HEAPS.length; i++) {
    const h = TRASH_HEAPS[i];
    const dx = (x - h.x) / h.radiusX;
    const dz = (z - h.z) / h.radiusZ;
    const distSq = dx * dx + dz * dz;
    if (distSq >= 1) continue;

    // Smooth dome falloff (1 - d^2)^1.5 + slight organic ripple
    const falloff = Math.pow(1 - distSq, 1.5);
    const ripple =
      0.08 * Math.sin(x * 1.35 + i * 1.7) * Math.cos(z * 1.25 - i * 0.9) * falloff;
    const y = Math.max(0, h.height * falloff + ripple);
    if (y > maxY) maxY = y;
    sumBlend += y * 0.14;
  }

  return maxY + Math.min(0.45, sumBlend);
}
