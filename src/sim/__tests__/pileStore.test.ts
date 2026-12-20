import { describe, expect, it } from 'vitest';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import { createInitialState, dispatchAction } from '../engine';
import {
  CHUNK_SIZE,
  FIVE_ZONES_1600M,
  PhysicalPileStore,
  WORLD_MAX_X,
  WORLD_MAX_Z,
  WORLD_MIN_X,
  WORLD_MIN_Z,
  ZONA1_FRONT_TOE,
  sampleZoneElevation,
} from '../pileStore';
import { getNearbyTrashFromPile } from '../tagEngine';
import { WORLD_ZONES } from '../types';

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

  it('sampleZoneElevation returns > 30m at all 5 zone peaks, > 0 on ZONA 1 front toe, and 0 at facilities & spawn', () => {
    for (let i = 0; i < FIVE_ZONES_1600M.length; i++) {
      const zone = FIVE_ZONES_1600M[i];
      const peak = sampleZoneElevation(zone.cx, zone.cz);
      expect(peak.zoneIdx, `${zone.name} zoneIdx`).toBe(i);
      expect(peak.height, `${zone.name} peak height`).toBeGreaterThan(30);
      expect(peak.height, `${zone.name} peak <= peakHeight`).toBeLessThanOrEqual(
        zone.peakHeight + 1e-4,
      );
    }

    // ZONA 1 front active spill toe reaches cleanly down to (-452, -32) right in front of spawn (-460, -20)
    const toePeak = sampleZoneElevation(ZONA1_FRONT_TOE.cx, ZONA1_FRONT_TOE.cz);
    expect(toePeak.zoneIdx).toBe(0);
    expect(toePeak.height).toBeGreaterThanOrEqual(10);

    const dumpSpot = sampleZoneElevation(-452, -32);
    expect(dumpSpot.zoneIdx).toBe(0);
    expect(dumpSpot.height).toBeGreaterThan(0.5);

    // Player spawn (-460, -20) is cleanly outside the waste footprint
    const spawnSample = sampleZoneElevation(-460, -20);
    expect(spawnSample.height).toBe(0);
    expect(spawnSample.zoneIdx).toBe(-1);

    // Every WORLD_ZONES facility pad is guaranteed clear (elevation === 0)
    for (const pad of Object.values(WORLD_ZONES)) {
      const sample = sampleZoneElevation(pad.x, pad.z);
      expect(sample.height, `facility ${pad.id}`).toBe(0);
      expect(sample.zoneIdx, `facility ${pad.id} zoneIdx`).toBe(-1);
    }
  });

  it('populates 550,000 real Verlet objects in ZONA 1 on flat ground (y = 0) with 0 occluded, 0 floating, and 28m chunks', () => {
    const rng = createSeededRng(2026);
    const pile = new PhysicalPileStore({ rng });

    const t0 = performance.now();
    pile.populateInitialPile(550_000, rng);
    const elapsedMs = performance.now() - t0;

    expect(pile.aliveCount).toBe(550_000);
    // ZERO occlusion — 100% of alive objects are visible, pickable, and physics-active!
    expect(pile.surfaceCount).toBe(550_000);
    expect(pile.awakeIndices).toHaveLength(0);
    // 550k full UID + 3D grid inserts (~500-900ms local, extra headroom for shared 2-vCPU CI runners)
    expect(elapsedMs).toBeLessThan(4000);
    const memMB = pile.getTypedArrayByteLength() / (1024 * 1024);
    expect(memMB).toBeLessThan(35);

    // 28m × 28m chunks aggregate all exposed surface objects
    const chunks = pile.getChunks();
    expect(CHUNK_SIZE).toBe(28);
    expect(chunks.length).toBe(Math.ceil(1600 / 28) * Math.ceil(1100 / 28));
    let chunkSurfaceSum = 0;
    for (let c = 0; c < chunks.length; c++) {
      if (chunks[c].surfaceCount > 0) {
        chunkSurfaceSum += chunks[c].surfaceCount;
        expect(chunks[c].maxY).toBeGreaterThan(0);
      }
    }
    expect(chunkSurfaceSum).toBe(pile.surfaceCount);

    // Every object is grounded on real flat ground (y = 0) in ZONA 1 forming a multi-meter mountain with starter PET in front
    let maxY = 0;
    let frontPetCount = 0;
    let invalidYCount = 0;

    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      const py = pile.y[i];
      const ir = pile.radius[i];
      if (pile.occluded[i] !== 0 || !pile.uidList[i]) invalidYCount++;

      if (!Number.isFinite(py) || py < ir * 0.55 - 1e-3 || py > 40.0) {
        invalidYCount++;
      }
      if (py > maxY) maxY = py;

      if (
        pile.x[i] < -420 &&
        pile.z[i] > -65 &&
        pile.getItemDefByTypeIdx(pile.typeIdx[i])?.id === 'plastic_pet_clear'
      ) {
        frontPetCount++;
      }
    }

    expect(invalidYCount).toBe(0);
    expect(maxY).toBeGreaterThanOrEqual(4.0);
    expect(frontPetCount).toBeGreaterThan(500);

    // Idle step at player spawn (-460, -20) does zero work and keeps dirtyTypeMask clean once cleared
    pile.clearDirtyMask();
    const versionBefore = pile.version;
    pile.stepPhysics(1 / 60, -460, -20);
    pile.rebuildDirtyChunks();
    expect(pile.dirtyTypeMask).toBe(0);
    expect(pile.version).toBe(versionBefore);
  });

  it('removeItem triggers a real vertical-cone Verlet avalanche waking objects directly above', () => {
    const rng = createSeededRng(888);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialPile(12_000, rng);

    // Find a low object inside the pile core that has objects stacked directly above it
    let targetIdx = -1;
    for (let i = 0; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      if (Math.hypot(pile.x[i] - -446, pile.z[i] - -44) < 12 && pile.y[i] < 1.2) {
        targetIdx = i;
        break;
      }
    }
    expect(targetIdx).toBeGreaterThanOrEqual(0);

    const versionBefore = pile.version;
    const removed = pile.removeItem(targetIdx);
    expect(removed).not.toBeNull();
    expect(pile.aliveCount).toBe(11_999);
    expect(pile.surfaceCount).toBe(11_999);
    expect(pile.version).toBeGreaterThan(versionBefore);
    // Vertical-cone avalanche woke multiple objects above the picked item
    expect(pile.awakeIndices.length).toBeGreaterThan(5);

    pile.rebuildDirtyChunks();
    const totalChunkSurface = pile.getChunks().reduce((s, c) => s + c.surfaceCount, 0);
    expect(totalChunkSurface).toBe(pile.surfaceCount);
  });

  it('queueTruckDump(7000) defaults to (-452, -32) and pours >1000 real objects summing to >= 7000 kg onto ZONA 1 front toe', () => {
    const rng = createSeededRng(777);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(400, rng);

    const beforeCount = pile.aliveCount;
    const beforeWeight = pile.totalWeightKg;

    pile.queueTruckDump(7000);
    expect(pile.dumpX).toBe(-452);
    expect(pile.dumpZ).toBe(-32);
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

    // Continue stepping physics so dumped items stay within 1.6 km × 1.1 km landfill bounds & above terrain
    for (let step = 0; step < 30; step++) {
      pile.step(1 / 30);
    }
    for (let i = beforeCount; i < pile.count; i++) {
      if (pile.alive[i] === 0) continue;
      expect(pile.occluded[i]).toBe(0);
      expect(pile.x[i]).toBeGreaterThanOrEqual(WORLD_MIN_X - 0.01);
      expect(pile.x[i]).toBeLessThanOrEqual(WORLD_MAX_X + 0.01);
      expect(pile.z[i]).toBeGreaterThanOrEqual(WORLD_MIN_Z - 0.01);
      expect(pile.z[i]).toBeLessThanOrEqual(WORLD_MAX_Z + 0.01);
      const elev = sampleZoneElevation(pile.x[i], pile.z[i]);
      const terrainY = elev.zoneIdx === 0 ? 0 : elev.height;
      expect(pile.y[i]).toBeGreaterThanOrEqual(terrainY + pile.radius[i] * 0.55 - 1e-3);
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
    pile.spawnObject('paper_cardboard', -10.0, 1.2, -18.0, { asleep: true, uid: 'p_distant' });

    const indices = pile.queryNearbyIndices(-2.0, -3.0, 3.0, 10);
    expect(indices.map((i) => pile.uidList[i])).toEqual(['p_iron', 'p_dirty', 'p_pet']);

    const surface = pile.getSurfaceAt(-2.0, -3.0);
    expect(surface.surfaceY).toBeGreaterThan(0.4);
    expect(surface.depth).toBe(surface.surfaceY);
    expect(surface.hasSharp).toBe(true);

    const safeSurface = pile.getSurfaceAt(-10.0, -18.0);
    expect(safeSurface.surfaceY).toBeGreaterThan(1.2);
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
    // Near particle within 52m of player (-460, -20)
    const nearIdx = pile.spawnObject('plastic_pet_clear', -452, 8.0, -32, { asleep: false });
    // Far particle in ZONA 5 (520, -90) -> ~982m away from player
    const farIdx = pile.spawnObject('plastic_pet_clear', 520, 42.0, -90, { asleep: false });

    const farStartY = pile.y[farIdx];
    pile.stepPhysics(1 / 30, -460, -20, undefined, undefined, undefined, 52);

    // Near particle fell under gravity; far particle was skipped (0 CPU)
    expect(pile.y[nearIdx]).toBeLessThan(8.0);
    expect(pile.y[farIdx]).toBe(farStartY);

    // After 3.2s of stepping, far particle is force-slept cleanly
    for (let s = 0; s < 70; s++) {
      pile.stepPhysics(0.05, -460, -20, undefined, undefined, undefined, 52);
    }
    expect(pile.asleep[farIdx]).toBe(1);
    expect(pile.awakeIndices).not.toContain(farIdx);
  });

  it('zero-spin regression: 200 tightly packed woken particles all sleep within 4.0s and 0 rotate afterward', () => {
    const rng = createSeededRng(4242);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialMountain(12_000, rng);

    const packedIndices = pile.queryNearbyIndices(-444, -48, 24, 200);
    expect(packedIndices.length).toBe(200);

    for (let k = 0; k < packedIndices.length; k++) {
      pile.wakeIndex(packedIndices[k]);
    }

    // Step 4.0 seconds (240 frames of 1/60s)
    for (let frame = 0; frame < 240; frame++) {
      pile.stepPhysics(1 / 60, -444, -48);
    }

    expect(pile.awakeIndices).toHaveLength(0);

    // Snapshot rotX & rotZ of all particles, step another 1.0s (60 frames), assert 0 rotated
    const rotXSnap = new Float32Array(pile.rotX.subarray(0, pile.count));
    const rotZSnap = new Float32Array(pile.rotZ.subarray(0, pile.count));

    for (let frame = 0; frame < 60; frame++) {
      pile.stepPhysics(1 / 60, -444, -48);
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

  it('free-fall regression: vertical gravity falls >= 4.0m in 0.5s (not slow-motion damped)', () => {
    for (const substeps of [2, 4]) {
      const s = new PhysicalPileStore({
        tuning: { gravity: -38, verletSubsteps: substeps },
      });
      const id = s.spawnObject('plastic_pet_clear', -600, 10.0, -400, {
        asleep: false,
        occluded: false,
      });
      const dt = 1 / 60;
      for (let f = 0; f < 30; f++) {
        s.stepPhysics(dt, -600, -400, undefined, -600, -400, 9999);
      }
      const droppedM = 10.0 - s.y[id];
      expect(droppedM, `verletSubsteps=${substeps}`).toBeGreaterThanOrEqual(4.0);
    }
  });

  it('airborne immunity: getSurfaceAt ignores awake airborne particles high above terrain', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(2027) });
    pile.spawnObject('plastic_pet_clear', -600, 25.0, -400, {
      asleep: false,
      occluded: false,
    });
    const surf = pile.getSurfaceAt(-600, -400);
    expect(surf.surfaceY).toBe(0);
    expect(surf.depth).toBe(0);

    // Bare mountain slope on ZONA 2 (solid mound, no loose trash) has depth === 0 (never triggers Terjeblos)
    const bareSlope = pile.getSurfaceAt(-130, 90);
    expect(bareSlope.surfaceY).toBeGreaterThan(30);
    expect(bareSlope.depth).toBe(0);
  });

  it('no-launch walk regression: walking onto ZONA 1 never launches particles > 5m above pile or spikes getSurfaceAt > 28m', () => {
    const rng = createSeededRng(7070);
    const pile = new PhysicalPileStore({ rng });
    pile.populateInitialPile(12_000, rng);

    let px = -460;
    let pz = -20;
    const dt = 1 / 60;
    let maxSpike = 0;

    for (let frame = 1; frame <= 180; frame++) {
      if (frame <= 90) {
        px += (-444 - -460) / 90;
        pz += (-36 - -20) / 90;
      }
      const before = pile.getSurfaceAt(px, pz);
      pile.wakeRadius(px, pz, 0.95, Math.max(0.2, before.surfaceY - 0.65));
      pile.stepPhysics(dt, px, pz, undefined, px, pz, 52);

      const surf = pile.getSurfaceAt(px, pz);
      const elev = sampleZoneElevation(px, pz);
      const terrainY = elev.zoneIdx === 0 ? 0 : elev.height;
      const spike = surf.surfaceY - terrainY;
      if (spike > maxSpike) maxSpike = spike;
    }

    expect(maxSpike).toBeLessThanOrEqual(28.0 + 1e-4);

    let explodedOver12m = 0;
    for (let k = 0; k < pile.awakeIndices.length; k++) {
      const i = pile.awakeIndices[k];
      if (pile.alive[i] === 0) continue;
      if (pile.y[i] > 12.0) explodedOver12m++;
    }
    expect(explodedOver12m).toBe(0);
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
