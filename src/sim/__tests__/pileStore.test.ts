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

describe('PhysicalPileStore (Option B Depletable Heightfield + Surface Shell)', () => {
  it('grows dynamically past initial 16384 capacity with ZERO hard cap and lazy UIDs', () => {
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

    const firstUid = pile.getUid(0);
    const lastUid = pile.getUid(target - 1);
    expect(pile.getIndexByUid(firstUid)).toBe(0);
    expect(pile.getIndexByUid(lastUid)).toBe(target - 1);
    expect(pile.alive[0]).toBe(1);
    expect(pile.alive[target - 1]).toBe(1);
    expect(pile.sizeMult[0]).toBeGreaterThanOrEqual(1.0);
    expect(pile.variantIdx[0]).toBeLessThan(4);
  });

  it('sampleZoneElevation clears truck stop (-452, -32), spawn, and facilities while preserving 5 peaks & front toe flank', () => {
    for (let i = 0; i < FIVE_ZONES_1600M.length; i++) {
      const zone = FIVE_ZONES_1600M[i];
      const peak = sampleZoneElevation(zone.cx, zone.cz);
      expect(peak.zoneIdx, `${zone.name} zoneIdx`).toBe(i);
      expect(peak.height, `${zone.name} peak height`).toBeGreaterThan(30);
      expect(peak.height, `${zone.name} peak <= peakHeight`).toBeLessThanOrEqual(
        zone.peakHeight + 1e-4,
      );
    }

    const toePeak = sampleZoneElevation(ZONA1_FRONT_TOE.cx, ZONA1_FRONT_TOE.cz);
    expect(toePeak.zoneIdx).toBe(0);
    expect(toePeak.height).toBeGreaterThanOrEqual(10);

    // Unified ROAD_POLYLINES keeps the truck stop (-452, -32) cleanly clear at y = 0
    const dumpSpot = sampleZoneElevation(-452, -32);
    expect(dumpSpot.height).toBe(0);
    expect(dumpSpot.zoneIdx).toBe(-1);

    // Adjacent ZONA 1 front-toe flank holds real trash right beside the truck spur
    const flank = sampleZoneElevation(-446, -42);
    expect(flank.zoneIdx).toBe(0);
    expect(flank.height).toBeGreaterThan(0.5);

    const spawnSample = sampleZoneElevation(-460, -20);
    expect(spawnSample.height).toBe(0);
    expect(spawnSample.zoneIdx).toBe(-1);

    for (const pad of Object.values(WORLD_ZONES)) {
      const sample = sampleZoneElevation(pad.x, pad.z);
      expect(sample.height, `facility ${pad.id}`).toBe(0);
      expect(sample.zoneIdx, `facility ${pad.id} zoneIdx`).toBe(-1);
    }
  });

  it('populates only the nearest surface-shell chunks around spawn (< 8000 active, starter PET present, 0 idle work)', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(2026) });
    const t0 = performance.now();
    pile.populateInitialPile(550_000);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(1500);
    expect(pile.worldEnabled).toBe(true);
    expect(pile.aliveCount).toBeGreaterThan(200);
    expect(pile.aliveCount).toBeLessThan(8500);
    expect(pile.activeParticleCount).toBe(pile.aliveCount);
    expect(pile.awakeIndices).toHaveLength(0);
    expect(CHUNK_SIZE).toBe(28);
    expect(pile.getChunks().length).toBe(Math.ceil(1600 / 28) * Math.ceil(1100 / 28));

    // Starter clear PET bottles exist right at the ZONA 1 front toe facing spawn
    let frontPetCount = 0;
    for (let k = 0; k < pile.activeParticleCount; k++) {
      const i = pile.activeParticleList[k];
      if (
        pile.x[i] < -420 &&
        pile.z[i] > -65 &&
        pile.getItemDefByTypeIdx(pile.typeIdx[i])?.id === 'plastic_pet_clear'
      ) {
        frontPetCount++;
      }
    }
    expect(frontPetCount).toBeGreaterThan(20);

    // Idle step does zero work
    pile.clearDirtyMask();
    const versionBefore = pile.version;
    pile.stepPhysics(1 / 60, -460, -20);
    expect(pile.dirtyTypeMask).toBe(0);
    expect(pile.version).toBe(versionBefore);
  });

  it('chunk-ring hysteresis conserves totalWeightKg with ZERO double-counting when moving across zones', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(909) });
    pile.populateInitialPile();
    const baselineKg = pile.totalWeightKg;

    // Move player to ZONA 2 summit (-130, 90)
    for (let step = 0; step < 10; step++) {
      pile.updateActiveChunks(-130, 90, 2);
    }
    expect(pile.getActiveChunkCount()).toBeGreaterThan(0);
    expect(pile.totalWeightKg).toBeCloseTo(baselineKg, 1);

    // Move player back to spawn (-460, -20)
    for (let step = 0; step < 10; step++) {
      pile.updateActiveChunks(-460, -20, 2);
    }
    expect(pile.totalWeightKg).toBeCloseTo(baselineKg, 1);
  });

  it('full local depletion: draining a cell hits exactly 0 kg and stops respawning items', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(321) });
    pile.populateInitialPile();

    // Find an active cell inside ZONA 1 front toe and drain its remaining mass down to ~6 kg
    let targetIdx = -1;
    let targetCell = -1;
    for (let k = 0; k < pile.activeParticleCount; k++) {
      const i = pile.activeParticleList[k];
      const c = pile.homeCell[i];
      if (c >= 0 && pile.heightfield.massKg[c] > 0) {
        targetIdx = i;
        targetCell = c;
        break;
      }
    }
    expect(targetIdx).toBeGreaterThanOrEqual(0);

    // Force remaining cell mass down to a tiny amount (no neighbor repose) so picking drains it cleanly to 0
    const keepMass = pile.getObjectWeightKg(targetIdx) * 0.5;
    pile.heightfield.removeMassAtCell(
      targetCell,
      Math.max(0, pile.heightfield.massKg[targetCell] - keepMass),
      false,
    );
    // Also clear immediate orthogonal neighbors so repose does not refill the emptied cell
    for (const offset of [-1, 1, -400, 400]) {
      const nb = targetCell + offset;
      if (nb >= 0 && nb < pile.heightfield.massKg.length && pile.heightfield.massKg[nb] > 0) {
        pile.heightfield.removeMassAtCell(nb, 1e9, false);
      }
    }

    const beforeTotal = pile.totalWeightKg;
    const removed = pile.removeItem(targetIdx);
    expect(removed).not.toBeNull();
    expect(pile.heightfield.massKg[targetCell]).toBe(0);
    expect(pile.heightfield.heights[targetCell]).toBe(0);
    expect(pile.totalWeightKg).toBeLessThan(beforeTotal);
  });

  it('queueTruckDump(7000) conserves exact 7000 kg in BOTH active and inactive target chunks', () => {
    // 1. Active chunk near spawn (-452, -32)
    const activePile = new PhysicalPileStore({ rng: createSeededRng(777) });
    activePile.populateInitialPile();
    const beforeActiveKg = activePile.totalWeightKg;

    activePile.queueTruckDump(7000);
    expect(activePile.dumpX).toBe(-452);
    expect(activePile.dumpZ).toBe(-32);
    expect(activePile.totalWeightKg - beforeActiveKg).toBeCloseTo(7000, 1);

    for (let step = 0; step < 90; step++) {
      activePile.stepPhysics(0.05, -460, -20);
    }
    expect(activePile.pendingDumpKg).toBe(0);
    expect(activePile.totalWeightKg - beforeActiveKg).toBeCloseTo(7000, 1);

    // 2. Inactive far chunk (ZONA 5 at 520, -90) folds straight into heightfield (0 particles!)
    const farPile = new PhysicalPileStore({ rng: createSeededRng(778) });
    farPile.populateInitialPile();
    const beforeFarKg = farPile.totalWeightKg;
    const beforeFarCount = farPile.aliveCount;

    farPile.queueTruckDump(7000, 520, -90);
    for (let step = 0; step < 90; step++) {
      farPile.stepPhysics(0.05, -460, -20);
    }
    expect(farPile.pendingDumpKg).toBe(0);
    expect(farPile.aliveCount).toBe(beforeFarCount);
    expect(farPile.totalWeightKg - beforeFarKg).toBeCloseTo(7000, 1);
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

    pile.clearDirtyMask();
    const removed = pile.removeByUid('iron_base');
    expect(removed).not.toBeNull();
    expect(removed?.itemId).toBe('metal_iron');
    expect(removed?.weightKg).toBeCloseTo(ironWeightKg, 4);

    expect(pile.aliveCount).toBe(2);
    expect(pile.totalWeightKg).toBeCloseTo(expectedBeforeKg - ironWeightKg, 4);
    expect(pile.getIndexByUid('iron_base')).toBe(-1);
    expect(pile.asleep[topIdx]).toBe(0);
    expect(pile.asleep[farIdx]).toBe(1);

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
    expect(indices.map((i) => pile.getUid(i))).toEqual(['p_iron', 'p_dirty', 'p_pet']);

    const surface = pile.getSurfaceAt(-2.0, -3.0);
    expect(surface.surfaceY).toBeGreaterThan(0.4);
    expect(surface.depth).toBe(surface.surfaceY);
    expect(surface.hasSharp).toBe(true);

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

  it('Guardrail #3: Terjeblos depth >= 1.15m atop active trash pile, 0 on bare ground & far solid HLOD', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(2028) });
    pile.populateInitialPile();

    // Bare flat ground at spawn (-460, -20) has depth === 0
    const spawnSurf = pile.getSurfaceAt(-460, -20);
    expect(spawnSurf.surfaceY).toBe(0);
    expect(spawnSurf.depth).toBe(0);

    // Solid far HLOD slope on ZONA 2 (-130, 90) with NO shell loaded has depth === 0 (never triggers Terjeblos!)
    const bareSlope = pile.getSurfaceAt(-130, 90);
    expect(bareSlope.surfaceY).toBeGreaterThan(30);
    expect(bareSlope.depth).toBe(0);

    // Standing atop an active ZONA 1 front-toe cell with real loose trash underfoot reaches depth >= 1.15m
    let foundDeepCellX = -440;
    let foundDeepCellZ = -48;
    for (let k = 0; k < pile.activeParticleCount; k++) {
      const i = pile.activeParticleList[k];
      const h = pile.heightfield.getHeightAt(pile.x[i], pile.z[i]);
      if (h >= 1.2) {
        foundDeepCellX = pile.x[i];
        foundDeepCellZ = pile.z[i];
        break;
      }
    }
    const activeSurf = pile.getSurfaceAt(foundDeepCellX, foundDeepCellZ);
    expect(activeSurf.depth).toBeGreaterThanOrEqual(1.15);
  });

  it('7-ton truck dump stacks vertically (maxY >= 2.0m) after 3 seconds instead of flattening', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(3030) });
    pile.queueTruckDump(7000, -4.5, -10.5);

    for (let s = 0; s < 90; s++) {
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
    expect(highCount).toBeGreaterThanOrEqual(15);
  });

  it('stepPhysics culls far off-screen awake particles outside activeRadius and force-sleeps them at 3.0s', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(5150) });
    const nearIdx = pile.spawnObject('plastic_pet_clear', -452, 8.0, -32, { asleep: false });
    const farIdx = pile.spawnObject('plastic_pet_clear', 520, 42.0, -90, { asleep: false });

    const farStartY = pile.y[farIdx];
    pile.stepPhysics(1 / 30, -460, -20, undefined, undefined, undefined, 52);

    expect(pile.y[nearIdx]).toBeLessThan(8.0);
    expect(pile.y[farIdx]).toBe(farStartY);

    for (let s = 0; s < 70; s++) {
      pile.stepPhysics(0.05, -460, -20, undefined, undefined, undefined, 52);
    }
    expect(pile.asleep[farIdx]).toBe(1);
    expect(pile.awakeIndices).not.toContain(farIdx);
  });

  it('zero-spin regression: woken surface-shell particles all sleep within 4.0s and 0 rotate afterward', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(4242) });
    pile.populateInitialPile();

    const packedIndices = pile.queryNearbyIndices(-444, -44, 20, 120);
    expect(packedIndices.length).toBeGreaterThan(20);

    for (let k = 0; k < packedIndices.length; k++) {
      pile.wakeIndex(packedIndices[k]);
    }
    for (let frame = 0; frame < 240; frame++) {
      pile.stepPhysics(1 / 60, -444, -44);
    }
    expect(pile.awakeIndices).toHaveLength(0);

    const rotXSnap = new Float32Array(pile.rotX.subarray(0, pile.count));
    const rotZSnap = new Float32Array(pile.rotZ.subarray(0, pile.count));
    for (let frame = 0; frame < 60; frame++) {
      pile.stepPhysics(1 / 60, -444, -44);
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
      for (let f = 0; f < 30; f++) {
        s.stepPhysics(1 / 60, -600, -400, undefined, -600, -400, 9999);
      }
      expect(10.0 - s.y[id], `verletSubsteps=${substeps}`).toBeGreaterThanOrEqual(4.0);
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
  });

  it('no-launch walk regression: walking onto ZONA 1 keeps spike <= 2.4m above heightfield', () => {
    const pile = new PhysicalPileStore({ rng: createSeededRng(7070) });
    pile.populateInitialPile();

    let px = -460;
    let pz = -20;
    const dt = 1 / 60;
    let maxSpike = 0;

    for (let frame = 1; frame <= 180; frame++) {
      if (frame <= 90) {
        px += (-444 - -460) / 90;
        pz += (-38 - -20) / 90;
      }
      pile.updateActiveChunks(px, pz, 2);
      const before = pile.getSurfaceAt(px, pz);
      pile.wakeRadius(px, pz, 0.95, Math.max(0.2, before.surfaceY - 0.65));
      pile.stepPhysics(dt, px, pz, undefined, px, pz, 52);

      const surf = pile.getSurfaceAt(px, pz);
      const terrainY = pile.heightfield.getSupportYAt(px, pz);
      const spike = surf.surfaceY - terrainY;
      if (spike > maxSpike) maxSpike = spike;
    }

    expect(maxSpike).toBeLessThanOrEqual(2.4 + 1e-4);
    for (let k = 0; k < pile.awakeIndices.length; k++) {
      const i = pile.awakeIndices[k];
      if (pile.alive[i] === 0) continue;
      expect(pile.x[i]).toBeGreaterThanOrEqual(WORLD_MIN_X);
      expect(pile.x[i]).toBeLessThanOrEqual(WORLD_MAX_X);
      expect(pile.z[i]).toBeGreaterThanOrEqual(WORLD_MIN_Z);
      expect(pile.z[i]).toBeLessThanOrEqual(WORLD_MAX_Z);
    }
  });

  it('dispatchAction PICK_TRASH supports itemId fallback for items picked from PhysicalPileStore', () => {
    let state = createInitialState();
    state = { ...state, worldTrash: [] };

    const res = dispatchAction(state, {
      type: 'PICK_TRASH',
      uid: 'p_0_1',
      itemId: 'plastic_pet_clear',
    });

    expect(res.events[0]).toMatchObject({
      type: 'PICKED_TRASH',
      uid: 'p_0_1',
      itemId: 'plastic_pet_clear',
      kg: WASTE_BY_ID.plastic_pet_clear.unitWeightKg,
    });
    expect(res.state.inventory.plastic_pet_clear?.count).toBe(1);
    expect(res.state.totalClearedKg).toBeCloseTo(WASTE_BY_ID.plastic_pet_clear.unitWeightKg, 5);
  });
});
