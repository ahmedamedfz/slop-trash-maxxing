/**
 * Phase I2 — Pure headless ImpactTelemetry tracker.
 * Tracks real-world climate impact metrics from waste-tech processing:
 * - CO2e avoided (kg)
 * - Carbon credits earned (tCO2e) & estimated Rupiah value
 * - Landfill volume saved (m^3)
 * - EPR (Extended Producer Responsibility) certificates earned
 */
export interface ImpactTelemetry {
  co2eAvoidedKg: number;
  carbonCreditsEarned: number;
  landfillVolumeSavedM3: number;
  eprCertificates: number;
}

export const CARBON_CREDIT_RP_PER_TCO2E = 150_000;
export const LANDFILL_DENSITY_KG_PER_M3 = 450;

export function createInitialImpactTelemetry(): ImpactTelemetry {
  return {
    co2eAvoidedKg: 0,
    carbonCreditsEarned: 0,
    landfillVolumeSavedM3: 0,
    eprCertificates: 0,
  };
}

/**
 * Computes incremental climate impact from a completed station batch.
 * 100% deterministic and pure (zero DOM/side-effects).
 */
export function applyBatchImpact(
  current: ImpactTelemetry,
  stationId: string,
  outputs: ReadonlyArray<{ materialId: string; kg: number }>,
): { next: ImpactTelemetry; addedCo2eKg: number; addedCarbonCredits: number } {
  let addedCo2eKg = 0;
  let addedVolumeM3 = 0;
  let addedEpr = 0;

  for (let i = 0; i < outputs.length; i++) {
    const out = outputs[i];
    if (!Number.isFinite(out.kg) || out.kg <= 0) continue;

    addedVolumeM3 += out.kg / LANDFILL_DENSITY_KG_PER_M3;

    if (out.materialId === 'prod_rpet_monomer_virgin' || stationId === 'petase_bioreactor') {
      // Enzymatic PETase avoids ~3.2 kg CO2e per kg virgin PET replaced (-92% vs fossil)
      addedCo2eKg += out.kg * 3.2;
      addedEpr += out.kg * 0.1;
    } else if (out.materialId === 'prod_htc_biochar' || stationId === 'htc_biochar_reactor') {
      // Permanent biochar sequesters ~2.6 kg CO2e per kg product
      addedCo2eKg += out.kg * 2.6;
    } else if (out.materialId === 'prod_nir_pet_grade_a' || stationId === 'nir_optical_table') {
      addedCo2eKg += out.kg * 1.4;
      addedEpr += out.kg * 0.08;
    } else if (out.materialId === 'prod_bioleached_metals' || stationId === 'bioleaching_lab') {
      // Urban mining avoids energy-intensive virgin ore smelting
      addedCo2eKg += out.kg * 8.5;
      addedEpr += out.kg * 0.25;
    } else if (out.materialId === 'prod_pyrolysis_syncrude') {
      addedCo2eKg += out.kg * 0.9;
      addedEpr += out.kg * 0.05;
    } else {
      // General recycling baseline avoidance
      addedCo2eKg += out.kg * 0.5;
    }
  }

  const nextCo2e = current.co2eAvoidedKg + addedCo2eKg;
  const nextCredits = nextCo2e / 1000;
  const addedCarbonCredits = nextCredits - current.carbonCreditsEarned;

  return {
    next: {
      co2eAvoidedKg: nextCo2e,
      carbonCreditsEarned: nextCredits,
      landfillVolumeSavedM3: current.landfillVolumeSavedM3 + addedVolumeM3,
      eprCertificates: current.eprCertificates + addedEpr,
    },
    addedCo2eKg,
    addedCarbonCredits,
  };
}

export function estimateCarbonCreditValueRp(telemetry: ImpactTelemetry): number {
  return Math.round(telemetry.carbonCreditsEarned * CARBON_CREDIT_RP_PER_TCO2E);
}
