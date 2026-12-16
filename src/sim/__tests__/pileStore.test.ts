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

    // Spot-check preserved entries before and after growth boundary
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

  it('populateInitialMountain spawns 6000 pre-settled real objects across all 5 zones with generous ZONA 1 front PET', () => {
    const rng = createSeededRng(101);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(6000, rng);

    expect(pile.aliveCount).toBe(6000);
    expect(pile.awakeIndices).toHaveLength(0);
    expect(pile.totalWeightKg).toBeGreaterThan(16_000);
    expect(pile.totalWeightKg).toBeLessThan(35_000);

    let maxY = 0;
    let frontPetCount = 0;
    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      if (pile.y[i] > maxY) maxY = pile.y[i];
      if (
        pile.x[i] <= -33 &&
        pile.z[i] >= -24 &&
        pile.getItemDefByTypeIdx(pile.typeIdx[i])?.id === 'plastic_pet_clear'
      ) {
        frontPetCount++;
      }
    }

    expect(maxY).toBeGreaterThanOrEqual(4.0);
    expect(maxY).toBeLessThanOrEqual(11.0);
    expect(frontPetCount).toBeGreaterThan(60);

    // Idle step does zero work and keeps dirtyTypeMask clean once cleared
    pile.clearDirtyMask();
    pile.step(1 / 60);
    expect(pile.dirtyTypeMask).toBe(0);
  });

  it('queueTruckDump(7000, -58, -14) pours >1000 real objects summing to >= 7000 kg onto ZONA 1', () => {
    const rng = createSeededRng(777);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(400, rng);

    const beforeCount = pile.aliveCount;
    const beforeWeight = pile.totalWeightKg;

    pile.queueTruckDump(7000, -58, -14);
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

    // Local O(1) spatial query returns closest items within radius
    const indices = pile.queryNearbyIndices(-2.0, -3.0, 3.0, 10);
    expect(indices.map((i) => pile.uidList[i])).toEqual(['p_iron', 'p_dirty', 'p_pet']);

    // Surface query detects depth and Sharp hazard underfoot
    const surface = pile.getSurfaceAt(-2.0, -3.0);
    expect(surface.surfaceY).toBeGreaterThan(0.4);
    expect(surface.depth).toBe(surface.surfaceY);
    expect(surface.hasSharp).toBe(true);

    const safeSurface = pile.getSurfaceAt(-10.0, -18.0);
    expect(safeSurface.surfaceY).toBeGreaterThan(2.0);
    expect(safeSurface.hasSharp).toBe(false);

    // Needle-in-a-Haystack at Lv.0: returns ALL nearby including locked items, sorted by distance
    const state = createInitialState();
    const nearbyLv0 = getNearbyTrashFromPile(state, pile, -2.0, -3.0);
    expect(nearbyLv0.map((c) => c.node.uid)).toEqual(['p_iron', 'p_dirty', 'p_pet']);
    expect(nearbyLv0[0].canPick).toBe(false);
    expect(nearbyLv0[0].blockReason).toBe('BAG_LOCKED');
    expect(nearbyLv0[0].hazardWarning).toBe('sharp');
    expect(nearbyLv0[2].canPick).toBe(true);

    // Sorting Hook Lv.2 prioritizes pickable items
    state.tools.sorting_hook = 2;
    const nearbyHook = getNearbyTrashFromPile(state, pile, -2.0, -3.0);
    expect(nearbyHook[0].node.uid).toBe('p_pet');
    expect(nearbyHook[0].prioritized).toBe(true);

    // Hand Magnet Lv.1 extends Metallic range and elevates pickable Metallic items
    const magnetState = createInitialState();
    magnetState.bags.bag_metal_glass = 1;
    magnetState.tools.hand_magnet = 1;
    const nearbyMagnet = getNearbyTrashFromPile(magnetState, pile, -2.0, -3.0);
    expect(nearbyMagnet[0].node.uid).toBe('p_iron');
    expect(nearbyMagnet[0].prioritized).toBe(true);
    expect(nearbyMagnet[1].node.uid).toBe('p_can_far');
    expect(nearbyMagnet[1].prioritized).toBe(true);
  });

  it('populateInitialMountain(4200) forms a realistic 3.2m-7.5m mountain with zero severe ellipsoidal overlaps', () => {
    const rng = createSeededRng(2026);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(4200, rng);

    expect(pile.aliveCount).toBe(4200);

    let maxY = 0;
    let severeOverlaps = 0;

    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      if (pile.y[i] > maxY) maxY = pile.y[i];

      // Check local neighbors within 0.85m horizontally for severe ellipsoidal overlap
      const nearby = pile.queryNearbyIndices(pile.x[i], pile.z[i], 0.85, 32);
      for (let k = 0; k < nearby.length; k++) {
        const j = nearby[k];
        if (j <= i) continue;
        const dx = pile.x[i] - pile.x[j];
        const dy = pile.y[i] - pile.y[j];
        const dz = pile.z[i] - pile.z[j];
        const sy = dy / 0.62;
        const ellipDist = Math.sqrt(dx * dx + sy * sy + dz * dz);
        const contactSumR = (pile.radius[i] + pile.radius[j]) * 0.88;
        // Severe overlap = penetrating more than 35% into ellipsoidal contact hull
        if (ellipDist < contactSumR * 0.65) {
          severeOverlaps++;
        }
      }
    }

    expect(maxY).toBeGreaterThanOrEqual(3.2);
    expect(maxY).toBeLessThanOrEqual(7.5);
    expect(severeOverlaps).toBe(0);
  });

  it('7-ton truck dump stacks vertically (maxY >= 2.0m) after 3 seconds instead of flattening', () => {
    const rng = createSeededRng(3030);
    const pile = new PhysicalPileStore({ rng });

    // Empty floor — pure 7-ton dump must form a tall 3D heap on its own!
    pile.queueTruckDump(7000, -4.5, -10.5);

    // Pour & step physics for 3.0 seconds (60 steps of 0.05s)
    for (let s = 0; s < 60; s++) {
      pile.step(0.05);
    }

    // Step another 1.5s to let the poured heap settle under gravity + friction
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

  it('guarantees ZERO floating particles, strict underneath support, gravity stability (<0.35m drop), and full variant/sizeMult diversity', () => {
    const rng = createSeededRng(2025);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(4200, rng);

    expect(pile.aliveCount).toBe(4200);

    let floatingCount = 0;
    let maxY = 0;
    const seenVariants = new Set<number>();
    let minSizeMult = Infinity;
    let maxSizeMult = 0;
    let megaCount = 0;
    const aliveIndices: number[] = [];

    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      aliveIndices.push(i);

      seenVariants.add(pile.variantIdx[i]);
      const sm = pile.sizeMult[i];
      if (sm < minSizeMult) minSizeMult = sm;
      if (sm > maxSizeMult) maxSizeMult = sm;
      if (sm >= 3.0) megaCount++;

      const ir = pile.radius[i];
      const iy = pile.y[i];
      if (iy > maxY) maxY = iy;

      // Touches ground floor (floorY = ir * 0.55)
      if (iy <= ir * 0.55 + 0.03) continue;

      // Otherwise MUST have at least one alive neighbor strictly underneath
      const nearby = pile.queryNearbyIndices(pile.x[i], pile.z[i], ir + 0.65, 128);
      let supported = false;
      for (let k = 0; k < nearby.length; k++) {
        const j = nearby[k];
        if (j === i || pile.alive[j] === 0) continue;
        const dy = iy - pile.y[j];
        if (dy <= 0) continue;
        const dx = pile.x[i] - pile.x[j];
        const dz = pile.z[i] - pile.z[j];
        const horizDist = Math.sqrt(dx * dx + dz * dz);
        const sumR = (ir + pile.radius[j]) * 0.88;
        if (horizDist <= sumR * 0.78 && dy <= sumR * 0.80) {
          supported = true;
          break;
        }
      }

      if (!supported) {
        floatingCount++;
      }
    }

    expect(maxY).toBeGreaterThanOrEqual(3.2);
    expect(maxY).toBeLessThanOrEqual(7.5);
    expect(floatingCount).toBe(0);
    expect([...seenVariants].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(minSizeMult).toBeGreaterThanOrEqual(1.0);
    expect(minSizeMult).toBeLessThan(1.1);
    expect(maxSizeMult).toBeGreaterThan(3.8);
    expect(maxSizeMult).toBeLessThanOrEqual(4.0);
    expect(megaCount).toBeGreaterThan(200);

    // Wake the top 25% highest particles and run 30 frames of -38 m/s^2 gravity;
    // average vertical drop must be < 0.35m (proving they are genuinely seated, not floating!)
    aliveIndices.sort((a, b) => pile.y[a] - pile.y[b]);
    const topStart = Math.floor(aliveIndices.length * 0.75);
    const topIndices = aliveIndices.slice(topStart);
    const initialY = new Float32Array(topIndices.length);
    for (let k = 0; k < topIndices.length; k++) {
      const idx = topIndices[k];
      initialY[k] = pile.y[idx];
      pile.asleep[idx] = 0;
      pile.sleepTimer[idx] = 0;
      pile.awakeIndices.push(idx);
    }

    for (let frame = 0; frame < 30; frame++) {
      pile.step(1 / 60);
    }

    let totalDrop = 0;
    for (let k = 0; k < topIndices.length; k++) {
      const idx = topIndices[k];
      const drop = Math.max(0, initialY[k] - pile.y[idx]);
      totalDrop += drop;
    }
    const avgDrop = totalDrop / topIndices.length;
    expect(avgDrop).toBeLessThan(0.35);
  });

  it('zero-spin regression: 200 tightly packed woken particles all sleep within 4.0s and 0 rotate afterward', () => {
    const rng = createSeededRng(4242);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(1200, rng);

    // Wake 200 tightly packed particles around ZONA 1's center
    const zona1 = FIVE_ZONES[0];
    const packedIndices = pile.queryNearbyIndices(zona1.cx, zona1.cz, 12, 200);
    expect(packedIndices.length).toBe(200);

    for (let k = 0; k < packedIndices.length; k++) {
      const idx = packedIndices[k];
      pile.asleep[idx] = 0;
      pile.sleepTimer[idx] = 0;
      pile.awakeIndices.push(idx);
    }

    // Step 4.0 seconds (240 frames of 1/60s)
    for (let frame = 0; frame < 240; frame++) {
      pile.step(1 / 60);
    }

    expect(pile.awakeIndices).toHaveLength(0);

    // Snapshot rotX & rotZ of all particles, step another 1.0s (60 frames), assert 0 rotated
    const rotXSnap = new Float32Array(pile.rotX.subarray(0, pile.count));
    const rotZSnap = new Float32Array(pile.rotZ.subarray(0, pile.count));

    for (let frame = 0; frame < 60; frame++) {
      pile.step(1 / 60);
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

  it('populates ALL 5 hectare-scale zones (ZONA 1..5) with >200 grounded objects each and 0 floating particles', () => {
    const rng = createSeededRng(5555);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(6000, rng);

    expect(pile.aliveCount).toBe(6000);
    expect(FIVE_ZONES).toHaveLength(5);

    const zoneCounts = new Array<number>(FIVE_ZONES.length).fill(0);
    let floatingCount = 0;

    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      const px = pile.x[i];
      const py = pile.y[i];
      const pz = pile.z[i];
      const ir = pile.radius[i];

      // Attribute to matching zone ellipse (with small tolerance for grounded roll-out)
      for (let z = 0; z < FIVE_ZONES.length; z++) {
        const zone = FIVE_ZONES[z];
        const nx = (px - zone.cx) / (zone.rx + 2.0);
        const nz = (pz - zone.cz) / (zone.rz + 2.0);
        if (nx * nx + nz * nz <= 1.0) {
          zoneCounts[z]++;
          break;
        }
      }

      if (py <= ir * 0.55 + 0.03) continue;

      const nearby = pile.queryNearbyIndices(px, pz, ir + 0.65, 128);
      let supported = false;
      for (let k = 0; k < nearby.length; k++) {
        const j = nearby[k];
        if (j === i || pile.alive[j] === 0) continue;
        const dy = py - pile.y[j];
        if (dy <= 0) continue;
        const dx = px - pile.x[j];
        const dz = pz - pile.z[j];
        const horizDist = Math.sqrt(dx * dx + dz * dz);
        const sumR = (ir + pile.radius[j]) * 0.88;
        if (horizDist <= sumR * 0.78 && dy <= sumR * 0.8) {
          supported = true;
          break;
        }
      }
      if (!supported) {
        floatingCount++;
      }
    }

    for (let z = 0; z < FIVE_ZONES.length; z++) {
      expect(zoneCounts[z], `${FIVE_ZONES[z].name} count`).toBeGreaterThan(200);
    }
    expect(floatingCount).toBe(0);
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
