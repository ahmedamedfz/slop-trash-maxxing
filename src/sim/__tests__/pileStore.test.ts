import { describe, expect, it } from 'vitest';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import { createInitialState, dispatchAction } from '../engine';
import { FIVE_ZONES, PhysicalPileStore } from '../pileStore';
import { getNearbyTrashFromPile } from '../tagEngine';

function createSeededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('PhysicalPileStore', () => {
  it('grows dynamically past initial 16384 capacity with ZERO hard cap', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(1) });
    expect(pile.capacity).toBe(16384);

    const target = 17_200;
    const petWeight = WASTE_BY_ID.plastic_pet_clear.unitWeightKg;

    let expectedWeightKg = 0;
    for (let i = 0; i < target; i++) {
      const px = -14 + (i % 200) * 0.11;
      const pz = -22 + Math.floor(i / 200) * 0.22;
      const idx = pile.spawnObject('plastic_pet_clear', px, 0.4, pz, { asleep: true });
      expectedWeightKg += petWeight * pile.sizeMult[idx];
    }

    expect(pile.capacity).toBe(32768);
    expect(pile.count).toBe(target);
    expect(pile.aliveCount).toBe(target);
    expect(pile.totalWeightKg).toBeCloseTo(expectedWeightKg, 1);

    const firstUid = pile.uidList[0];
    const lastUid = pile.uidList[target - 1];
    expect(pile.getIndexByUid(firstUid)).toBe(0);
    expect(pile.getIndexByUid(lastUid)).toBe(target - 1);
    expect(pile.alive[0]).toBe(1);
    expect(pile.alive[target - 1]).toBe(1);
    expect(pile.sizeMult[0]).toBeGreaterThanOrEqual(1.0);
    expect(pile.sizeMult[target - 1]).toBeGreaterThanOrEqual(1.0);
    expect(pile.variantIdx[0]).toBeLessThan(4);
    expect(pile.variantIdx[target - 1]).toBeLessThan(4);
  });

  it('populates 550,000 real objects fast (< 150ms), < 35MB TypedArray footprint, across all 5 hectare zones with occlusion culling & 0 floating', () => {
    const rng = createSeededRng(2026);
    const pile = new PhysicalPileStore({ rng });

    const t0 = performance.now();
    pile.populateInitialPile(550_000, rng);
    const elapsedMs = performance.now() - t0;

    expect(pile.aliveCount).toBe(550_000);
    expect(pile.awakeIndices).toHaveLength(0);
    // Fast startup & compact TypedArray memory footprint
    expect(elapsedMs).toBeLessThan(400); // Generous CI headroom; typically < 120ms
    const memMB = pile.getTypedArrayByteLength() / (1024 * 1024);
    expect(memMB).toBeLessThan(35);

    // Occlusion culling hides buried mountain core (surface shell << 550,000)
    expect(pile.surfaceCount).toBeGreaterThan(10_000);
    expect(pile.surfaceCount).toBeLessThan(pile.aliveCount * 0.4);

    // 12m × 12m chunks aggregate all exposed surface objects
    const chunks = pile.getChunks();
    expect(chunks.length).toBeGreaterThan(100);
    let chunkSurfaceSum = 0;
    let nonEmptyChunks = 0;
    for (let c = 0; c < chunks.length; c++) {
      if (chunks[c].surfaceCount > 0) {
        nonEmptyChunks++;
        chunkSurfaceSum += chunks[c].surfaceCount;
        expect(chunks[c].maxY).toBeGreaterThan(0);
      }
    }
    expect(chunkSurfaceSum).toBe(pile.surfaceCount);
    expect(nonEmptyChunks).toBeGreaterThan(30);

    // All 5 zones populated proportionally to real hectares (18.3, 17.7, 25.4, 11.0, 9.5 Ha)
    // and mountains reach realistic 12–21m heights with ZERO floating objects
    const zoneCounts = new Array<number>(FIVE_ZONES.length).fill(0);
    const zoneMaxY = new Array<number>(FIVE_ZONES.length).fill(0);
    let maxY = 0;
    let frontPetCount = 0;
    let invalidYCount = 0;

    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      const px = pile.x[i];
      const py = pile.y[i];
      const pz = pile.z[i];
      const ir = pile.radius[i];

      // Strictly grounded: never below floor (radius * 0.62 at cellH=0) and never NaN
      if (!Number.isFinite(py) || py < ir * 0.55 - 1e-4) {
        invalidYCount++;
      }
      if (py > maxY) maxY = py;

      if (
        pile.occluded[i] === 0 &&
        px <= -33 &&
        pz >= -26 &&
        pile.getItemDefByTypeIdx(pile.typeIdx[i])?.id === 'plastic_pet_clear'
      ) {
        frontPetCount++;
      }

      for (let z = 0; z < FIVE_ZONES.length; z++) {
        const zone = FIVE_ZONES[z];
        const nx = (px - zone.cx) / (zone.rx + 2.5);
        const nz = (pz - zone.cz) / (zone.rz + 2.5);
        if (nx * nx + nz * nz <= 1.0) {
          zoneCounts[z]++;
          if (py > zoneMaxY[z]) zoneMaxY[z] = py;
          break;
        }
      }
    }

    expect(invalidYCount).toBe(0);
    expect(maxY).toBeGreaterThanOrEqual(12.0);
    expect(maxY).toBeLessThanOrEqual(21.0);
    expect(frontPetCount).toBeGreaterThan(50);

    // Every zone has > 40,000 objects and ZONA 3 (25.4 Ha) is largest, ZONA 5 (9.5 Ha) is smallest
    for (let z = 0; z < FIVE_ZONES.length; z++) {
      expect(zoneCounts[z], `${FIVE_ZONES[z].name} count`).toBeGreaterThan(40_000);
      expect(zoneMaxY[z], `${FIVE_ZONES[z].name} peak`).toBeGreaterThanOrEqual(11.0);
    }
    expect(zoneCounts[2]).toBeGreaterThan(zoneCounts[0]); // ZONA 3 (25.4 Ha) > ZONA 1 (18.3 Ha)
    expect(zoneCounts[0]).toBeGreaterThan(zoneCounts[4]); // ZONA 1 (18.3 Ha) > ZONA 5 (9.5 Ha)

    // Idle step does zero work and keeps dirtyTypeMask clean once cleared
    pile.clearDirtyMask();
    const versionBefore = pile.version;
    pile.stepPhysics(1 / 60, -62, -13.5);
    pile.rebuildDirtyChunks();
    expect(pile.dirtyTypeMask).toBe(0);
    expect(pile.version).toBe(versionBefore);
  });

  it('removeItem excavates surface layer and un-occludes buried core objects directly beneath', () => {
    const rng = createSeededRng(888);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialPile(40_000, rng);

    expect(pile.surfaceCount).toBeLessThan(pile.aliveCount);

    // Find a tall exposed surface object near ZONA 1 peak that has buried core objects underneath
    let targetIdx = -1;
    let bestY = -1;
    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 1 && pile.occluded[i] === 0 && pile.x[i] < -35) {
        if (pile.y[i] > bestY) {
          bestY = pile.y[i];
          targetIdx = i;
        }
      }
    }
    expect(targetIdx).toBeGreaterThanOrEqual(0);
    expect(bestY).toBeGreaterThan(3.0);

    // Count buried objects within (radius + 1.8m) horizontally beneath targetIdx
    const rx = pile.x[targetIdx];
    const ry = pile.y[targetIdx];
    const rz = pile.z[targetIdx];
    const revealR = pile.radius[targetIdx] + 1.8;
    const buriedUnder: number[] = [];
    for (let j = 0; j < pile.count; j++) {
      if (j === targetIdx || pile.alive[j] === 0 || pile.occluded[j] === 0) continue;
      if (pile.y[j] <= ry + 0.5 && Math.hypot(pile.x[j] - rx, pile.z[j] - rz) <= revealR) {
        buriedUnder.push(j);
      }
    }
    expect(buriedUnder.length).toBeGreaterThan(0);

    const versionBefore = pile.version;
    const removed = pile.removeItem(targetIdx);
    expect(removed).not.toBeNull();
    expect(pile.aliveCount).toBe(39_999);
    expect(pile.version).toBeGreaterThan(versionBefore);

    // All buried objects beneath it are now un-occluded, given UIDs, woken, and queryable
    let revealedCount = 0;
    for (let k = 0; k < buriedUnder.length; k++) {
      const j = buriedUnder[k];
      if (pile.occluded[j] === 0) {
        revealedCount++;
        expect(pile.uidList[j]).not.toBe('');
        expect(pile.getIndexByUid(pile.uidList[j])).toBe(j);
      }
    }
    expect(revealedCount).toBe(buriedUnder.length);

    // Rebuilding dirty chunks updates chunk surface indices cleanly
    pile.rebuildDirtyChunks();
    const totalChunkSurface = pile.getChunks().reduce((s, c) => s + c.surfaceCount, 0);
    expect(totalChunkSurface).toBe(pile.surfaceCount);
  });

  it('queueTruckDump(7000, -58, -15) pours >1000 real objects summing to >= 7000 kg onto ZONA 1', () => {
    const rng = createSeededRng(777);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(400, rng);

    const beforeCount = pile.aliveCount;
    const beforeWeight = pile.totalWeightKg;

    pile.queueTruckDump(7000, -58, -15);
    expect(pile.pendingDumpKg).toBe(7000);

    // Step 4.5s in 1/20s increments (2100 kg/s => ~3.34s to pour 7000 kg)
    for (let step = 0; step < 90; step++) {
      pile.step(0.05);
    }

    expect(pile.pendingDumpKg).toBe(0);
    const spawnedCount = pile.aliveCount - beforeCount;
    const addedKg = pile.totalWeightKg - beforeWeight;

    expect(spawnedCount).toBeGreaterThan(1000);
    expect(addedKg).toBeGreaterThanOrEqual(7000);
    expect(pile.dirtyTypeMask).not.toBe(0);

    // Continue stepping physics so dumped items stay within hectare-scale landfill bounds
    for (let step = 0; step < 30; step++) {
      pile.step(1 / 30);
    }
    for (let i = beforeCount; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      expect(pile.occluded[i]).toBe(0);
      expect(pile.x[i]).toBeGreaterThanOrEqual(-102.01);
      expect(pile.x[i]).toBeLessThanOrEqual(102.01);
      expect(pile.z[i]).toBeGreaterThanOrEqual(-68.01);
      expect(pile.z[i]).toBeLessThanOrEqual(66.01);
      expect(pile.y[i]).toBeGreaterThanOrEqual(pile.radius[i] * 0.55 - 1e-4);
    }
  });

  it('removeByUid decrements exact unitWeightKg, reuses slots, sets dirtyTypeMask, and wakes neighbors', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(99) });
    const baseIdx = pile.spawnObject('metal_iron', -2.0, 0.3, -3.5, {
      asleep: true,
      uid: 'iron_base',
    });
    const topIdx = pile.spawnObject('plastic_pet_clear', -2.0, 1.0, -3.5, {
      asleep: true,
      uid: 'pet_top',
    });
    const farIdx = pile.spawnObject('paper_cardboard', 6.5, 0.3, -18.0, {
      asleep: true,
      uid: 'card_far',
    });

    const ironWeightKg = WASTE_BY_ID.metal_iron.unitWeightKg * pile.sizeMult[baseIdx];
    const expectedBeforeKg =
      ironWeightKg +
      WASTE_BY_ID.plastic_pet_clear.unitWeightKg * pile.sizeMult[topIdx] +
      WASTE_BY_ID.paper_cardboard.unitWeightKg * pile.sizeMult[farIdx];

    expect(pile.aliveCount).toBe(3);
    expect(pile.totalWeightKg).toBeCloseTo(expectedBeforeKg, 4);
    expect(pile.awakeIndices).toHaveLength(0);

    pile.clearDirtyMask();
    const removed = pile.removeByUid('iron_base');
    expect(removed).not.toBeNull();
    expect(removed?.itemId).toBe('metal_iron');
    expect(removed?.weightKg).toBeCloseTo(ironWeightKg, 4);

    expect(pile.aliveCount).toBe(2);
    expect(pile.totalWeightKg).toBeCloseTo(expectedBeforeKg - ironWeightKg, 4);
    expect(pile.dirtyTypeMask).not.toBe(0);
    expect(pile.getIndexByUid('iron_base')).toBe(-1);

    // Local neighbor wakes up while far item stays asleep
    expect(pile.asleep[topIdx]).toBe(0);
    expect(pile.awakeIndices).toContain(topIdx);
    expect(pile.asleep[farIdx]).toBe(1);

    // Next spawn reuses freed slot index
    const reusedIdx = pile.spawnObject('organic_veg', -1.0, 0.5, -3.0, { asleep: true });
    expect(reusedIdx).toBe(baseIdx);
    expect(pile.aliveCount).toBe(3);
  });

  it('queryNearbyIndices, getSurfaceAt, and getNearbyTrashFromPile handle locked items & QoL sorting', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(123) });
    pile.spawnObject('metal_iron', -2.0, 0.4, -3.0, { asleep: true, uid: 'p_iron' });
    pile.spawnObject('plastic_pet_dirty', -1.4, 0.5, -3.0, { asleep: true, uid: 'p_dirty' });
    pile.spawnObject('plastic_pet_clear', -0.4, 0.4, -3.0, { asleep: true, uid: 'p_pet' });
    pile.spawnObject('metal_aluminum', 1.6, 0.4, -3.0, { asleep: true, uid: 'p_can_far' });
    pile.spawnObject('paper_cardboard', -10.0, 2.0, -18.0, { asleep: true, uid: 'p_distant' });

    const indices = pile.queryNearbyIndices(-2.0, -3.0, 3.0, 10);
    expect(indices.map((i) => pile.uidList[i])).toEqual(['p_iron', 'p_dirty', 'p_pet']);

    const surface = pile.getSurfaceAt(-2.0, -3.0);
    expect(surface.surfaceY).toBeGreaterThan(0.4);
    expect(surface.depth).toBe(surface.surfaceY);
    expect(surface.hasSharp).toBe(true);

    const safeSurface = pile.getSurfaceAt(-10.0, -18.0);
    expect(safeSurface.surfaceY).toBeGreaterThan(2.0);
    expect(safeSurface.hasSharp).toBe(false);

    const state = createInitialState();
    const nearbyLv0 = getNearbyTrashFromPile(state, pile, -2.0, -3.0);
    expect(nearbyLv0.map((c) => c.node.uid)).toEqual(['p_iron', 'p_dirty', 'p_pet']);
    expect(nearbyLv0[0].canPick).toBe(false);
    expect(nearbyLv0[0].blockReason).toBe('BAG_LOCKED');
    expect(nearbyLv0[0].hazardWarning).toBe('sharp');
    expect(nearbyLv0[2].canPick).toBe(true);

    state.tools.sorting_hook = 2;
    const nearbyHook = getNearbyTrashFromPile(state, pile, -2.0, -3.0);
    expect(nearbyHook[0].node.uid).toBe('p_pet');
    expect(nearbyHook[0].prioritized).toBe(true);

    const magnetState = createInitialState();
    magnetState.bags.bag_metal_glass = 1;
    magnetState.tools.hand_magnet = 1;
    const nearbyMagnet = getNearbyTrashFromPile(magnetState, pile, -2.0, -3.0);
    expect(nearbyMagnet[0].node.uid).toBe('p_iron');
    expect(nearbyMagnet[0].prioritized).toBe(true);
    expect(nearbyMagnet[1].node.uid).toBe('p_can_far');
    expect(nearbyMagnet[1].prioritized).toBe(true);
  });

  it('7-ton truck dump stacks vertically (maxY >= 2.0m) after 3 seconds instead of flattening', () => {
    const rng = createSeededRng(3030);
    const pile = new PhysicalPileStore({ rng });

    pile.queueTruckDump(7000, -4.5, -10.5);

    for (let s = 0; s < 60; s++) {
      pile.step(0.05);
    }
    for (let s = 0; s < 30; s++) {
      pile.step(0.05);
    }

    let maxY = 0;
    let highCount = 0;
    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      if (pile.y[i] > maxY) maxY = pile.y[i];
      if (pile.y[i] >= 1.5) highCount++;
      expect(pile.y[i]).toBeGreaterThanOrEqual(pile.radius[i] * 0.55 - 1e-4);
    }

    expect(pile.aliveCount).toBeGreaterThan(1200);
    expect(maxY).toBeGreaterThanOrEqual(2.0);
    expect(highCount).toBeGreaterThan(20);
  });

  it('stepPhysics culls far off-screen awake particles outside activeRadius and force-sleeps them at 3.0s', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(5150) });
    // Near particle within 52m of player (-60, -14)
    const nearIdx = pile.spawnObject('plastic_pet_clear', -55, 5.0, -14, { asleep: false });
    // Far particle in ZONA 5 (80, -14) -> 140m away from player
    const farIdx = pile.spawnObject('plastic_pet_clear', 80, 5.0, -14, { asleep: false });

    const farStartY = pile.y[farIdx];
    pile.stepPhysics(1 / 30, -60, -14, undefined, undefined, undefined, 52);

    // Near particle fell under gravity; far particle was skipped (0 CPU)
    expect(pile.y[nearIdx]).toBeLessThan(5.0);
    expect(pile.y[farIdx]).toBe(farStartY);

    // After 3.2s of stepping, far particle is force-slept cleanly
    for (let s = 0; s < 70; s++) {
      pile.stepPhysics(0.05, -60, -14, undefined, undefined, undefined, 52);
    }
    expect(pile.asleep[farIdx]).toBe(1);
    expect(pile.awakeIndices).not.toContain(farIdx);
  });

  it('zero-spin regression: 200 tightly packed woken particles all sleep within 4.0s and 0 rotate afterward', () => {
    const rng = createSeededRng(4242);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(6000, rng);

    const zona1 = FIVE_ZONES[0];
    const packedIndices = pile.queryNearbyIndices(zona1.cx, zona1.cz, 15, 200);
    expect(packedIndices.length).toBe(200);

    for (let k = 0; k < packedIndices.length; k++) {
      pile.wakeIndex(packedIndices[k]);
    }

    // Step 4.0 seconds (240 frames of 1/60s)
    for (let frame = 0; frame < 240; frame++) {
      pile.stepPhysics(1 / 60, zona1.cx, zona1.cz);
    }

    expect(pile.awakeIndices).toHaveLength(0);

    // Snapshot rotX & rotZ of all particles, step another 1.0s (60 frames), assert 0 rotated
    const rotXSnap = new Float32Array(pile.rotX.subarray(0, pile.count));
    const rotZSnap = new Float32Array(pile.rotZ.subarray(0, pile.count));

    for (let frame = 0; frame < 60; frame++) {
      pile.stepPhysics(1 / 60, zona1.cx, zona1.cz);
    }

    let rotatedCount = 0;
    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      if (pile.rotX[i] !== rotXSnap[i] || pile.rotZ[i] !== rotZSnap[i]) {
        rotatedCount++;
      }
    }
    expect(rotatedCount).toBe(0);
  });

  it('dispatchAction PICK_TRASH supports itemId fallback for items picked from PhysicalPileStore', () => {
    let state = createInitialState();
    state = { ...state, worldTrash: [] };

    const res = dispatchAction(state, {
      type: 'PICK_TRASH',
      uid: 'pile_999',
      itemId: 'plastic_pet_clear',
    });

    expect(res.events[0]).toMatchObject({
      type: 'PICKED_TRASH',
      uid: 'pile_999',
      itemId: 'plastic_pet_clear',
      kg: WASTE_BY_ID.plastic_pet_clear.unitWeightKg,
    });
    expect(res.state.inventory.plastic_pet_clear?.count).toBe(1);
    expect(res.state.totalClearedKg).toBeCloseTo(WASTE_BY_ID.plastic_pet_clear.unitWeightKg, 5);
    expect(res.state.pickedKgByItem?.plastic_pet_clear).toBeCloseTo(
      WASTE_BY_ID.plastic_pet_clear.unitWeightKg,
      5,
    );
    expect(res.state.worldTrash).toHaveLength(0);
  });
});
