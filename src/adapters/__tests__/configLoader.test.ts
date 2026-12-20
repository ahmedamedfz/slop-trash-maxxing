import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SATIRE_AND_WORKER_TUNING,
  loadValueChainCatalogs,
  sanitizeSatireTuning,
  validateValueChainPayload,
} from '../configLoader';
import { MATERIAL_CATALOG } from '../../sim/config/materialCatalog';
import { RECIPE_CATALOG } from '../../sim/config/recipeCatalog';
import { STATION_CATALOG } from '../../sim/config/stationCatalog';

describe('Phase K3 — configLoader strict schema validation & offline fallback', () => {
  it('accepts the full canonical 84-material, 70-recipe, 27-station payload', () => {
    const res = validateValueChainPayload(MATERIAL_CATALOG, RECIPE_CATALOG, STATION_CATALOG);
    expect(res.valid).toBe(true);
  });

  it('rejects negative prices and mass-conservation violations strictly', () => {
    const badMaterials = MATERIAL_CATALOG.map((m, idx) =>
      idx === 0 ? { ...m, marketRpPerKg: -500 } : m,
    );
    expect(validateValueChainPayload(badMaterials, RECIPE_CATALOG, STATION_CATALOG).valid).toBe(false);

    const badRecipes = RECIPE_CATALOG.map((r, idx) =>
      idx === 0
        ? {
            ...r,
            inputs: [{ materialId: 'plastic_pet_dirty', kg: 5 }],
            outputs: [{ materialId: 'mat_pet_washed', kg: 99 }],
          }
        : r,
    );
    const massCheck = validateValueChainPayload(MATERIAL_CATALOG, badRecipes, STATION_CATALOG);
    expect(massCheck.valid).toBe(false);
    expect(massCheck.reason).toContain('mass conservation');
  });

  it('sanitizes remote satire/worker tuning and preserves default debugSecretKey', () => {
    const clean = sanitizeSatireTuning({
      workerHireCostRp: -100,
      debugSecretKey: '  ',
      rainWasherSpeedMult: 1.5,
    });
    expect(clean.workerHireCostRp).toBe(DEFAULT_SATIRE_AND_WORKER_TUNING.workerHireCostRp);
    expect(clean.debugSecretKey).toBe('aduhai');
    expect(clean.rainWasherSpeedMult).toBe(1.5);
  });

  it('falls back safely to local canonical catalogs when offline or unconfigured', async () => {
    const cfg = await loadValueChainCatalogs();
    expect(cfg.materials.length).toBe(84);
    expect(cfg.recipes.length).toBe(70);
    expect(cfg.stations.length).toBe(27);
    expect(cfg.satireTuning.debugSecretKey).toBe('aduhai');
  });
});
