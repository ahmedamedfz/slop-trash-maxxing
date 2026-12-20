import { DEFAULT_GAME_CONFIG, validateGameConfig } from '../sim/config/gameConfig';
import { MATERIAL_CATALOG, type MaterialDef } from '../sim/config/materialCatalog';
import { RECIPE_CATALOG, type StationRecipeDef } from '../sim/config/recipeCatalog';
import { STATION_CATALOG, type StationDef } from '../sim/config/stationCatalog';
import type {
  AssetOverrideConfig,
  BagId,
  GameConfig,
  HealingItemDef,
  HealingItemId,
  ProcessingRecipe,
  WasteGroup,
  WasteItemDef,
  WasteTag,
  WasteTagDef,
  WorldTuningConfig,
} from '../sim/types';

interface RawWasteTagRow {
  id: WasteTag;
  name_id: string;
  name_en: string;
  desc_id: string;
  desc_en: string;
  penalty_id: string;
  penalty_en: string;
  counter_gear_id: string;
  counter_gear_en: string;
  machine_rule_id: string;
  machine_rule_en: string;
  color_hex: string;
  icon_key: string;
}

interface RawWasteItemRow {
  id: string;
  catalog_number: number;
  group_code: WasteGroup;
  bag_id: BagId;
  name_id: string;
  name_en: string;
  encyclopedia_id: string;
  encyclopedia_en: string;
  tags: WasteTag[];
  unit_weight_kg: number;
  base_raw_rp_per_kg: number;
  spawn_weight: number;
  enabled_in_phase1: boolean;
  color_hex: string;
  accent_hex: string;
  recipes: ProcessingRecipe[];
}

interface RawUpgradeRouteRow {
  id: string;
  kind: string;
  name_id: string;
  name_en: string;
  desc_id: string;
  desc_en: string;
  costs_rp: number[];
  stats: {
    clearFatigue?: number;
    clearInjury?: number;
    restoreStamina?: number;
  };
  accent_hex: string;
}

interface RawAssetRow {
  id: string;
  kind: 'procedural' | 'glb';
  animation_contract: 'rigid-instanced' | 'hero-mixer';
  public_url: string | null;
  scale_xyz: [number, number, number];
  offset_xyz: [number, number, number];
  rotation_xyz: [number, number, number];
}

async function fetchSupabaseTable<T>(
  baseUrl: string,
  publishableKey: string,
  queryPath: string,
): Promise<T[]> {
  const res = await fetch(`${baseUrl}/rest/v1/${queryPath}`, {
    headers: {
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Supabase REST ${queryPath} failed: ${res.status}`);
  }
  return (await res.json()) as T[];
}

/**
 * Loads the latest published GameConfig from Supabase REST API at startup.
 * Automatically falls back to DEFAULT_GAME_CONFIG when offline or unconfigured.
 */
export async function loadPublishedGameConfig(): Promise<GameConfig> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

  if (!baseUrl || !key) {
    return DEFAULT_GAME_CONFIG;
  }

  try {
    const [tagRows, itemRows, healingRows, tuningRows, assetRows, versionRows] =
      await Promise.all([
        fetchSupabaseTable<RawWasteTagRow>(
          baseUrl,
          key,
          'waste_tags?is_published=eq.true&order=sort_order.asc',
        ),
        fetchSupabaseTable<RawWasteItemRow>(
          baseUrl,
          key,
          'waste_items?is_published=eq.true&order=catalog_number.asc',
        ),
        fetchSupabaseTable<RawUpgradeRouteRow>(
          baseUrl,
          key,
          'upgrade_routes?kind=eq.healing&is_published=eq.true&order=sort_order.asc',
        ),
        fetchSupabaseTable<{ config: Partial<WorldTuningConfig> }>(
          baseUrl,
          key,
          'world_tuning?id=eq.default&is_published=eq.true',
        ),
        fetchSupabaseTable<RawAssetRow>(
          baseUrl,
          key,
          'asset_manifest?is_published=eq.true',
        ),
        fetchSupabaseTable<{ version_number: number }>(
          baseUrl,
          key,
          'config_versions?status=eq.published&order=version_number.desc&limit=1',
        ),
      ]);

    const wasteTags: WasteTagDef[] = tagRows.map((r) => ({
      id: r.id,
      nameId: r.name_id,
      nameEn: r.name_en,
      descId: r.desc_id,
      descEn: r.desc_en,
      penaltyId: r.penalty_id,
      penaltyEn: r.penalty_en,
      counterGearId: r.counter_gear_id,
      counterGearEn: r.counter_gear_en,
      machineRuleId: r.machine_rule_id,
      machineRuleEn: r.machine_rule_en,
      colorHex: r.color_hex,
      iconKey: r.icon_key,
    }));

    const wasteItems: WasteItemDef[] = itemRows.map((r) => ({
      id: r.id,
      catalogNumber: Number(r.catalog_number),
      group: r.group_code,
      bagId: r.bag_id,
      nameId: r.name_id,
      nameEn: r.name_en,
      encyclopediaId: r.encyclopedia_id,
      encyclopediaEn: r.encyclopedia_en,
      tags: Array.isArray(r.tags) ? r.tags : [],
      unitWeightKg: Number(r.unit_weight_kg),
      baseRawRpPerKg: Number(r.base_raw_rp_per_kg),
      spawnWeight: Number(r.spawn_weight ?? 1),
      enabledInPhase1: Boolean(r.enabled_in_phase1),
      colorHex: r.color_hex,
      accentHex: r.accent_hex,
      recipes: Array.isArray(r.recipes) ? r.recipes : [],
    }));

    const healingItems: HealingItemDef[] = healingRows.map((r) => ({
      id: r.id as HealingItemId,
      nameId: r.name_id,
      nameEn: r.name_en,
      descId: r.desc_id,
      descEn: r.desc_en,
      costRp: Number(r.costs_rp?.[0] ?? 1000),
      clearFatigue: Number(r.stats?.clearFatigue ?? 0),
      clearInjury: Number(r.stats?.clearInjury ?? 0),
      restoreStamina: Number(r.stats?.restoreStamina ?? 20),
      accentHex: r.accent_hex,
    }));

    const assetOverrides: AssetOverrideConfig[] = assetRows.map((r) => ({
      id: r.id,
      kind: r.kind,
      animationContract: r.animation_contract,
      publicUrl: r.public_url,
      scaleXyz: r.scale_xyz,
      offsetXyz: r.offset_xyz,
      rotationXyz: r.rotation_xyz,
    }));

    return validateGameConfig({
      version: versionRows[0]?.version_number ?? 1,
      source: 'supabase',
      wasteTags,
      wasteItems,
      healingItems,
      worldTuning: tuningRows[0]?.config
        ? { ...DEFAULT_GAME_CONFIG.worldTuning, ...tuningRows[0].config }
        : DEFAULT_GAME_CONFIG.worldTuning,
      assetOverrides,
    });
  } catch {
    return DEFAULT_GAME_CONFIG;
  }
}

export interface SatireAndWorkerTuning {
  workerHireCostRp: number;
  workerPpeCostRp: number;
  workerDailyWageRp: number;
  manualNguliBoostMult: number;
  whistleRadiusM: number;
  whistleBuffSec: number;
  whistleCooldownSec: number;
  rainNonMotorSpeedMult: number;
  rainWasherSpeedMult: number;
  dlhSidakIntervalDays: number;
  dlhAdipuraThreshold: number;
  dlhFineThreshold: number;
  dlhAdipuraGrantRp: number;
  dlhSidakFineRp: number;
  debugSecretKey: string;
}

export const DEFAULT_SATIRE_AND_WORKER_TUNING: SatireAndWorkerTuning = {
  workerHireCostRp: 75_000,
  workerPpeCostRp: 65_000,
  workerDailyWageRp: 15_000,
  manualNguliBoostMult: 1.6,
  whistleRadiusM: 35,
  whistleBuffSec: 15,
  whistleCooldownSec: 30,
  rainNonMotorSpeedMult: 0.8,
  rainWasherSpeedMult: 1.25,
  dlhSidakIntervalDays: 3,
  dlhAdipuraThreshold: 85,
  dlhFineThreshold: 60,
  dlhAdipuraGrantRp: 50_000,
  dlhSidakFineRp: 35_000,
  debugSecretKey: 'aduhai',
};

export interface ExtendedValueChainConfig {
  materials: readonly MaterialDef[];
  recipes: readonly StationRecipeDef[];
  stations: readonly StationDef[];
  satireTuning: SatireAndWorkerTuning;
  source: 'supabase' | 'local';
}

/** Strict runtime validator preventing corrupted remote payloads from breaking economy or sim. */
export function validateValueChainPayload(
  materials: unknown,
  recipes: unknown,
  stations: unknown,
): { valid: boolean; reason?: string } {
  if (!Array.isArray(materials) || materials.length < 23) {
    return { valid: false, reason: 'materials array missing or < 23' };
  }
  if (!Array.isArray(stations) || stations.length < 5) {
    return { valid: false, reason: 'stations array missing or < 5' };
  }
  if (!Array.isArray(recipes) || recipes.length < 23) {
    return { valid: false, reason: 'recipes array missing or < 23' };
  }

  for (const m of materials) {
    if (!m || typeof m !== 'object') return { valid: false, reason: 'invalid material row' };
    const row = m as Partial<MaterialDef>;
    if (typeof row.id !== 'string' || !row.id) return { valid: false, reason: 'material missing id' };
    if (typeof row.marketRpPerKg !== 'number' || !Number.isFinite(row.marketRpPerKg) || row.marketRpPerKg < 0) {
      return { valid: false, reason: `invalid marketRpPerKg on ${row.id}` };
    }
  }

  for (const r of recipes) {
    if (!r || typeof r !== 'object') return { valid: false, reason: 'invalid recipe row' };
    const row = r as Partial<StationRecipeDef>;
    if (typeof row.id !== 'string' || !row.id) return { valid: false, reason: 'recipe missing id' };
    if (!Array.isArray(row.inputs) || !Array.isArray(row.outputs)) {
      return { valid: false, reason: `recipe ${row.id} missing inputs/outputs` };
    }
    const inKg = row.inputs.reduce((s, x) => s + (Number(x?.kg) || 0), 0);
    const outKg = row.outputs.reduce((s, x) => s + (Number(x?.kg) || 0), 0);
    if (inKg <= 0 || outKg > inKg + 1e-6) {
      return { valid: false, reason: `mass conservation violated on ${row.id}` };
    }
  }

  return { valid: true };
}

export function sanitizeSatireTuning(raw?: Partial<SatireAndWorkerTuning> | null): SatireAndWorkerTuning {
  if (!raw || typeof raw !== 'object') return DEFAULT_SATIRE_AND_WORKER_TUNING;
  const num = (v: unknown, fallback: number, min = 0) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min ? v : fallback;
  return {
    workerHireCostRp: num(raw.workerHireCostRp, DEFAULT_SATIRE_AND_WORKER_TUNING.workerHireCostRp),
    workerPpeCostRp: num(raw.workerPpeCostRp, DEFAULT_SATIRE_AND_WORKER_TUNING.workerPpeCostRp),
    workerDailyWageRp: num(raw.workerDailyWageRp, DEFAULT_SATIRE_AND_WORKER_TUNING.workerDailyWageRp),
    manualNguliBoostMult: num(raw.manualNguliBoostMult, DEFAULT_SATIRE_AND_WORKER_TUNING.manualNguliBoostMult, 1),
    whistleRadiusM: num(raw.whistleRadiusM, DEFAULT_SATIRE_AND_WORKER_TUNING.whistleRadiusM, 1),
    whistleBuffSec: num(raw.whistleBuffSec, DEFAULT_SATIRE_AND_WORKER_TUNING.whistleBuffSec, 1),
    whistleCooldownSec: num(raw.whistleCooldownSec, DEFAULT_SATIRE_AND_WORKER_TUNING.whistleCooldownSec, 1),
    rainNonMotorSpeedMult: num(raw.rainNonMotorSpeedMult, DEFAULT_SATIRE_AND_WORKER_TUNING.rainNonMotorSpeedMult, 0.2),
    rainWasherSpeedMult: num(raw.rainWasherSpeedMult, DEFAULT_SATIRE_AND_WORKER_TUNING.rainWasherSpeedMult, 0.5),
    dlhSidakIntervalDays: num(raw.dlhSidakIntervalDays, DEFAULT_SATIRE_AND_WORKER_TUNING.dlhSidakIntervalDays, 1),
    dlhAdipuraThreshold: num(raw.dlhAdipuraThreshold, DEFAULT_SATIRE_AND_WORKER_TUNING.dlhAdipuraThreshold, 0),
    dlhFineThreshold: num(raw.dlhFineThreshold, DEFAULT_SATIRE_AND_WORKER_TUNING.dlhFineThreshold, 0),
    dlhAdipuraGrantRp: num(raw.dlhAdipuraGrantRp, DEFAULT_SATIRE_AND_WORKER_TUNING.dlhAdipuraGrantRp),
    dlhSidakFineRp: num(raw.dlhSidakFineRp, DEFAULT_SATIRE_AND_WORKER_TUNING.dlhSidakFineRp),
    debugSecretKey:
      typeof raw.debugSecretKey === 'string' && raw.debugSecretKey.trim()
        ? raw.debugSecretKey.trim()
        : DEFAULT_SATIRE_AND_WORKER_TUNING.debugSecretKey,
  };
}

/**
 * Best-effort loader for Phase K full value-chain & satire tuning from Supabase REST API.
 * Strictly validates remote payloads and safely falls back to local canonical catalogs
 * when offline, unconfigured, or corrupted.
 */
export async function loadValueChainCatalogs(): Promise<ExtendedValueChainConfig> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!baseUrl || !key) {
    return {
      materials: MATERIAL_CATALOG,
      recipes: RECIPE_CATALOG,
      stations: STATION_CATALOG,
      satireTuning: DEFAULT_SATIRE_AND_WORKER_TUNING,
      source: 'local',
    };
  }
  try {
    const [materials, recipes, stations, satireRows] = await Promise.all([
      fetchSupabaseTable<MaterialDef>(baseUrl, key, 'material_catalog?is_published=eq.true'),
      fetchSupabaseTable<StationRecipeDef>(baseUrl, key, 'recipe_catalog?is_published=eq.true'),
      fetchSupabaseTable<StationDef>(baseUrl, key, 'station_catalog?is_published=eq.true'),
      fetchSupabaseTable<{ config?: Partial<SatireAndWorkerTuning> }>(
        baseUrl,
        key,
        'satire_and_worker_tuning?is_published=eq.true&limit=1',
      ).catch(() => []),
    ]);
    const check = validateValueChainPayload(materials, recipes, stations);
    if (check.valid) {
      return {
        materials,
        recipes,
        stations,
        satireTuning: sanitizeSatireTuning(satireRows[0]?.config),
        source: 'supabase',
      };
    }
  } catch {
    // Graceful offline/unmigrated-table fallback
  }
  return {
    materials: MATERIAL_CATALOG,
    recipes: RECIPE_CATALOG,
    stations: STATION_CATALOG,
    satireTuning: DEFAULT_SATIRE_AND_WORKER_TUNING,
    source: 'local',
  };
}
