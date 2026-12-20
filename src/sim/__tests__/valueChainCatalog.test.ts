import { describe, expect, it } from 'vitest';
import { WASTE_CATALOG } from '../config/wasteCatalog';
import { MACHINE_IDS } from '../config/machines';
import {
  FINAL_MATERIAL_COUNT,
  INTERMEDIATE_MATERIAL_COUNT,
  MATERIAL_BY_ID,
  MATERIAL_CATALOG,
  MATERIAL_INDEX_BY_ID,
  MATERIAL_LIST,
  RAW_MATERIAL_COUNT,
} from '../config/materialCatalog';
import {
  RECIPES_BY_INPUT_ID,
  RECIPES_BY_STATION_ID,
  RECIPE_CATALOG,
} from '../config/recipeCatalog';
import {
  LEGACY_MACHINE_TO_STATION,
  STATION_BY_ID,
  STATION_CATALOG,
  STATION_CLUSTERS,
  getStationInMaxKg,
  getStationOutMaxKg,
  getStationPortWorldPos,
} from '../config/stationCatalog';
import { WORLD_MAX_X, WORLD_MAX_Z, WORLD_MIN_X, WORLD_MIN_Z } from '../worldLayout';

describe('Phase A: Value-Chain Catalogs (A1-A4)', () => {
  it('registers all 23 raw waste items with exact IDs and dense Int16Array indices', () => {
    expect(RAW_MATERIAL_COUNT).toBe(23);
    expect(WASTE_CATALOG).toHaveLength(23);
    expect(MATERIAL_LIST.length).toBe(
      RAW_MATERIAL_COUNT + INTERMEDIATE_MATERIAL_COUNT + FINAL_MATERIAL_COUNT,
    );
    expect(MATERIAL_CATALOG.length).toBe(MATERIAL_LIST.length);

    const seen = new Set<string>();
    for (let i = 0; i < MATERIAL_LIST.length; i++) {
      const mat = MATERIAL_LIST[i];
      expect(seen.has(mat.id), `Duplicate material id: ${mat.id}`).toBe(false);
      seen.add(mat.id);
      expect(MATERIAL_INDEX_BY_ID[mat.id]).toBe(i);
      expect(mat.unitWeightKg).toBeGreaterThan(0);
      expect(mat.marketRpPerKg).toBeGreaterThan(0);
      expect(mat.eduNoteId.length).toBeGreaterThan(0);
      expect(mat.eduNoteEn.length).toBeGreaterThan(0);
    }

    for (const raw of WASTE_CATALOG) {
      const mat = MATERIAL_BY_ID[raw.id];
      expect(mat, `Missing raw waste ${raw.id} in MATERIAL_CATALOG`).toBeDefined();
      expect(mat.stage).toBe('raw');
      expect(mat.group).toBe(raw.group);
      expect(mat.bagId).toBe(raw.bagId);
      expect(mat.marketRpPerKg).toBe(raw.baseRawRpPerKg);
    }
  });

  it('covers 100% (23/23) of WASTE_CATALOG items including all Group E B3 items with active recipes', () => {
    const groupEIds = WASTE_CATALOG.filter((w) => w.group === 'E').map((w) => w.id);
    expect(groupEIds).toEqual([
      'hazmat_battery',
      'hazmat_neon',
      'hazmat_ewaste',
      'hazmat_medical',
    ]);

    for (const raw of WASTE_CATALOG) {
      const recipes = RECIPES_BY_INPUT_ID[raw.id] ?? [];
      expect(
        recipes.length,
        `Raw waste item ${raw.id} has no active recipe in RECIPE_CATALOG`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('has valid materialId and stationId references on every recipe and no duplicate recipe IDs', () => {
    const seenRecipes = new Set<string>();
    for (const recipe of RECIPE_CATALOG) {
      expect(seenRecipes.has(recipe.id), `Duplicate recipe id: ${recipe.id}`).toBe(false);
      seenRecipes.add(recipe.id);

      expect(STATION_BY_ID[recipe.stationId], `Invalid stationId: ${recipe.stationId}`).toBeDefined();
      expect(recipe.inputs.length).toBeGreaterThanOrEqual(1);
      expect(recipe.outputs.length).toBeGreaterThanOrEqual(1);
      expect(recipe.baseDurationSec).toBeGreaterThan(0);

      for (const ing of recipe.inputs) {
        expect(MATERIAL_BY_ID[ing.materialId], `Invalid input ${ing.materialId} in ${recipe.id}`).toBeDefined();
        expect(ing.kg).toBeGreaterThan(0);
      }

      for (const out of recipe.outputs) {
        expect(MATERIAL_BY_ID[out.materialId], `Invalid output ${out.materialId} in ${recipe.id}`).toBeDefined();
        expect(out.kg).toBeGreaterThan(0);
      }
    }
  });

  it('enforces mass conservation (sum(outputs.kg) <= sum(inputs.kg)) on every recipe', () => {
    for (const recipe of RECIPE_CATALOG) {
      const inputKg = recipe.inputs.reduce((sum, i) => sum + i.kg, 0);
      const outputKg = recipe.outputs.reduce((sum, o) => sum + o.kg, 0);
      expect(
        outputKg,
        `Mass conservation violated in ${recipe.id}: out=${outputKg} > in=${inputKg}`,
      ).toBeLessThanOrEqual(inputKg + 1e-9);
    }
  });

  it('enforces positive profitability at every processing stage (incl. municipal B3 subsidy)', () => {
    for (const recipe of RECIPE_CATALOG) {
      const inputRp = recipe.inputs.reduce(
        (sum, i) => sum + i.kg * MATERIAL_BY_ID[i.materialId].marketRpPerKg,
        0,
      );
      const outputRp = recipe.outputs.reduce(
        (sum, o) => sum + o.kg * MATERIAL_BY_ID[o.materialId].marketRpPerKg,
        0,
      );
      const totalValueRp = outputRp + (recipe.subsidyRpPerBatch ?? 0);
      expect(
        totalValueRp,
        `Negative margin in ${recipe.id}: value=${totalValueRp} <= input=${inputRp}`,
      ).toBeGreaterThan(inputRp);
    }
  });

  it('ensures every intermediate material (mat_*) has both a producer and a consumer recipe', () => {
    const producers = new Set<string>();
    const consumers = new Set<string>();
    for (const recipe of RECIPE_CATALOG) {
      for (const o of recipe.outputs) producers.add(o.materialId);
      for (const i of recipe.inputs) consumers.add(i.materialId);
    }

    for (const mat of MATERIAL_LIST) {
      if (mat.stage !== 'intermediate') continue;
      expect(producers.has(mat.id), `Intermediate ${mat.id} has no producer recipe`).toBe(true);
      expect(consumers.has(mat.id), `Intermediate ${mat.id} has no consumer recipe`).toBe(true);
    }
  });

  it('maps all 5 legacy MachineIds validly and keeps all stations & ports inside world bounds', () => {
    expect(STATION_CATALOG.length).toBe(22);

    for (const legacyId of MACHINE_IDS) {
      const stationId = LEGACY_MACHINE_TO_STATION[legacyId];
      expect(stationId, `Missing legacy mapping for ${legacyId}`).toBeDefined();
      expect(STATION_BY_ID[stationId], `Mapped station ${stationId} missing`).toBeDefined();
    }

    for (const station of STATION_CATALOG) {
      expect(STATION_CLUSTERS[station.clusterId]).toBeDefined();
      expect(RECIPES_BY_STATION_ID[station.id]?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(station.upgradeCostsRp).toHaveLength(5);
      expect(getStationInMaxKg(station.id, 1)).toBe(station.inMaxKgLv1);
      expect(getStationOutMaxKg(station.id, 5)).toBeGreaterThan(station.outMaxKgLv1);

      const inPos = getStationPortWorldPos(station.id, 'in');
      const outPos = getStationPortWorldPos(station.id, 'out');
      const dist = Math.hypot(inPos.x - outPos.x, inPos.z - outPos.z);
      expect(dist).toBeGreaterThan(2.0);

      for (const pt of [inPos, outPos]) {
        expect(pt.x).toBeGreaterThan(WORLD_MIN_X);
        expect(pt.x).toBeLessThan(WORLD_MAX_X);
        expect(pt.z).toBeGreaterThan(WORLD_MIN_Z);
        expect(pt.z).toBeLessThan(WORLD_MAX_Z);
      }
    }
  });
});
