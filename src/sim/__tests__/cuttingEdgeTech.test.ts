import { describe, expect, it } from 'vitest';
import {
  CARBON_CREDIT_RP_PER_TCO2E,
  MATERIAL_BY_ID,
  MATERIAL_CATALOG,
  RECIPE_BY_ID,
  RECIPE_CATALOG,
  STATION_CATALOG,
  STATION_CLUSTERS,
  applyBatchImpact,
  buildStaticNavGraph,
  createInitialImpactTelemetry,
  estimateCarbonCreditValueRp,
  getClusterNavNode,
} from '../index';

describe('Phase I — Cutting-Edge Waste-Tech Showcase (27 Stations, 84 Materials, 70 Recipes)', () => {
  it('I1 & I2: exact catalog totals after Cluster 6 expansion', () => {
    expect(STATION_CATALOG).toHaveLength(27);
    expect(MATERIAL_CATALOG).toHaveLength(84);
    expect(RECIPE_CATALOG).toHaveLength(70);
    expect(STATION_CLUSTERS.green_tech_lab).toBeDefined();
    expect(STATION_CLUSTERS.green_tech_lab.centerX).toBe(-320);
    expect(STATION_CLUSTERS.green_tech_lab.centerZ).toBe(286);
  });

  it('I2: all 10 new cutting-edge recipes conserve mass and maintain positive margin', () => {
    const newRecipeIds = [
      'rec_nir_pet_dirty',
      'rec_nir_pet_clear',
      'rec_petase_flakes',
      'rec_petase_polyester',
      'rec_pyrolysis_sachet_scrubbed',
      'rec_pyrolysis_sachet_raw',
      'rec_htc_biochar_veg',
      'rec_htc_biochar_leaves',
      'rec_bioleach_ewaste',
      'rec_bioleach_battery',
    ];

    for (const id of newRecipeIds) {
      const r = RECIPE_BY_ID[id];
      expect(r, `Missing recipe ${id}`).toBeDefined();

      const inKg = r.inputs.reduce((s, x) => s + x.kg, 0);
      const outKg = r.outputs.reduce((s, x) => s + x.kg, 0);
      expect(outKg).toBeLessThanOrEqual(inKg);

      const inValue = r.inputs.reduce((s, x) => s + x.kg * MATERIAL_BY_ID[x.materialId].marketRpPerKg, 0);
      const outValue =
        r.outputs.reduce((s, x) => s + x.kg * MATERIAL_BY_ID[x.materialId].marketRpPerKg, 0) +
        (r.subsidyRpPerBatch ?? 0);
      expect(outValue, `Negative margin on ${id}`).toBeGreaterThan(inValue);
    }
  });

  it('I2: catalytic pyrolysis raw mode applies sulfur emission penalty vs scrubbed mode safe delta', () => {
    const scrubbed = RECIPE_BY_ID.rec_pyrolysis_sachet_scrubbed;
    const raw = RECIPE_BY_ID.rec_pyrolysis_sachet_raw;
    expect(scrubbed.environmentScoreDelta ?? 0).toBeGreaterThan(0);
    expect(raw.environmentScoreDelta ?? 0).toBeLessThan(0);
  });

  it('I2: ImpactTelemetry tracks CO2e avoided, carbon credits (tCO2e), landfill saved, & EPR certs', () => {
    let t = createInitialImpactTelemetry();
    const bioRes = applyBatchImpact(t, 'htc_biochar_reactor', [
      { materialId: 'prod_htc_biochar', kg: 100 },
    ]);
    t = bioRes.next;
    expect(t.co2eAvoidedKg).toBeCloseTo(260, 4);
    expect(t.carbonCreditsEarned).toBeCloseTo(0.26, 4);
    expect(estimateCarbonCreditValueRp(t)).toBe(Math.round(0.26 * CARBON_CREDIT_RP_PER_TCO2E));
    expect(t.landfillVolumeSavedM3).toBeGreaterThan(0);

    const petaseRes = applyBatchImpact(t, 'petase_bioreactor', [
      { materialId: 'prod_rpet_monomer_virgin', kg: 50 },
    ]);
    t = petaseRes.next;
    expect(t.co2eAvoidedKg).toBeCloseTo(260 + 50 * 3.2, 4);
    expect(t.eprCertificates).toBeCloseTo(5.0, 4);
  });

  it('I4: Cluster 6 (green_tech_lab) is connected in StaticRoadNavGraph', () => {
    const nav = buildStaticNavGraph();
    const nodeIdx = getClusterNavNode(nav, 'green_tech_lab');
    expect(nodeIdx).toBeGreaterThanOrEqual(0);
  });
});
