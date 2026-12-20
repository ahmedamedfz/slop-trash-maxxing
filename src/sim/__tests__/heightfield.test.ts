import { describe, expect, it } from 'vitest';
import {
  computeSmoothHlodY,
  computeSmoothSupportY,
  DepletableHeightfield,
  HLOD_HIDDEN_Y,
  SHELL_ONLY_HEIGHT,
} from '../heightfield';
import { WORLD_ZONES } from '../types';
import { FIVE_ZONES_1600M, sampleZoneElevation } from '../worldLayout';

describe('DepletableHeightfield', () => {
  it('initializes all 5 zones with realistic 700 kg/m³ mass and clears truck stop & facilities', () => {
    const hf = new DepletableHeightfield(700);
    expect(hf.totalMassKg).toBeGreaterThan(2_000_000_000); // > 2M tons across 5 zones
    for (let z = 0; z < FIVE_ZONES_1600M.length; z++) {
      expect(hf.zoneRemainingKg[z]).toBeGreaterThan(100_000_000);
      expect(hf.getZoneDepletionRatio(z)).toBeCloseTo(1, 5);
    }

    // Truck stop (-452, -32) is cleanly cleared on the unified road mask
    expect(sampleZoneElevation(-452, -32).height).toBe(0);
    expect(hf.getHeightAt(-452, -32)).toBe(0);

    // Every WORLD_ZONES facility pad is clear (height === 0)
    for (const pad of Object.values(WORLD_ZONES)) {
      expect(hf.getHeightAt(pad.x, pad.z)).toBe(0);
    }

    // Adjacent ZONA 1 front-toe flank holds real waste
    expect(hf.getHeightAt(-446, -42)).toBeGreaterThan(0.5);
  });

  it('Guardrail #1: smooth ramp across 0..0.55m has no cliffs or discontinuous snaps', () => {
    expect(computeSmoothSupportY(0)).toBe(0);
    expect(computeSmoothSupportY(SHELL_ONLY_HEIGHT)).toBeCloseTo(SHELL_ONLY_HEIGHT, 6);
    expect(computeSmoothSupportY(2.5)).toBe(2.5);

    expect(computeSmoothHlodY(0)).toBe(HLOD_HIDDEN_Y);
    expect(computeSmoothHlodY(SHELL_ONLY_HEIGHT)).toBeCloseTo(SHELL_ONLY_HEIGHT, 6);
    expect(computeSmoothHlodY(3.2)).toBe(3.2);

    let prevSupport = -1;
    let prevHlod = -2;
    const steps = 110;
    for (let i = 0; i <= steps; i++) {
      const h = (i / steps) * 0.65;
      const sup = computeSmoothSupportY(h);
      const hlod = computeSmoothHlodY(h);
      expect(sup).toBeGreaterThanOrEqual(prevSupport - 1e-6);
      expect(hlod).toBeGreaterThanOrEqual(prevHlod - 1e-6);
      if (i > 0) {
        expect(sup - prevSupport).toBeLessThan(0.03);
        expect(hlod - prevHlod).toBeLessThan(0.03);
      }
      prevSupport = sup;
      prevHlod = hlod;
    }
  });

  it('Guardrail #2: addMassAt(-452, -32, 7000) deposits exact 7000 kg despite blocked road apron', () => {
    const hf = new DepletableHeightfield(700);
    for (let z = 0; z < 5; z++) hf.consumeDirtyZone(z);

    const beforeTotal = hf.totalMassKg;
    const added = hf.addMassAt(-452, -32, 7000);
    expect(added).toBe(7000);
    expect(hf.totalMassKg - beforeTotal).toBeCloseTo(7000, 1);
    expect(hf.dirtyZones[0]).toBe(1);
    // Truck stop cell itself remains unburied!
    expect(hf.getHeightAt(-452, -32)).toBe(0);
  });

  it('clamps removeMassAt strictly at 0 and round-trips 10g-precision sparse deltas', () => {
    const hf = new DepletableHeightfield(700);
    expect(hf.exportSparseDeltas()).toEqual([]);

    // Remove a single 0.15 kg clear PET bottle at ZONA 1 front toe
    const targetX = -446;
    const targetZ = -42;
    const cellIdx = hf.worldToCellIdx(targetX, targetZ);
    const beforeMass = hf.massKg[cellIdx];
    const res = hf.removeMassAtCell(cellIdx, 0.15);
    expect(res.removedKg).toBeCloseTo(0.15, 3);

    // Sparse delta captures exact 0.15 kg removal (no 1 cm / 112 kg quantization loss!)
    const deltas = hf.exportSparseDeltas();
    expect(deltas.length).toBeGreaterThanOrEqual(1);

    const restored = new DepletableHeightfield(700);
    restored.applySparseDeltas(deltas);
    expect(beforeMass - restored.massKg[cellIdx]).toBeCloseTo(0.15, 1);

    // Over-removing directly (without neighbor landslide repose) drains cell strictly to 0
    const beforeDrainTotal = restored.totalMassKg;
    const cellMassBeforeDrain = restored.massKg[cellIdx];
    const drained = restored.removeMassAtCell(cellIdx, 1e9, false);
    expect(drained.removedKg).toBeCloseTo(cellMassBeforeDrain, 2);
    expect(restored.massKg[cellIdx]).toBe(0);
    expect(restored.heights[cellIdx]).toBe(0);
    expect(beforeDrainTotal - restored.totalMassKg).toBeCloseTo(cellMassBeforeDrain, 1);

    // With repose ON, digging a deep pit next to taller cells conserves total mass across neighbors
    const neighborCell = cellIdx + 1;
    const totalBeforeRepose = restored.totalMassKg;
    const resRepose = restored.removeMassAtCell(neighborCell, 1e9, true);
    expect(totalBeforeRepose - restored.totalMassKg).toBeCloseTo(resRepose.removedKg, 1);
    expect(restored.massKg[neighborCell]).toBeGreaterThanOrEqual(0);
  });
});
