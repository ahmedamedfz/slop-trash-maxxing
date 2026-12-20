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

export interface ExtendedValueChainConfig {
  materials: readonly MaterialDef[];
  recipes: readonly StationRecipeDef[];
  stations: readonly StationDef[];
  source: 'supabase' | 'local';
}

/**
 * Best-effort loader for Phase A value-chain catalogs from Supabase REST API.
 * Gracefully falls back to local authoritative catalogs until slop-trash-admin
 * publishes `material_catalog`, `recipe_catalog`, and `station_catalog` tables.
 */
export async function loadValueChainCatalogs(): Promise<ExtendedValueChainConfig> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  if (!baseUrl || !key) {
    return {
      materials: MATERIAL_CATALOG,
      recipes: RECIPE_CATALOG,
      stations: STATION_CATALOG,
      source: 'local',
    };
  }
  try {
    const [materials, recipes, stations] = await Promise.all([
      fetchSupabaseTable<MaterialDef>(baseUrl, key, 'material_catalog?is_published=eq.true'),
      fetchSupabaseTable<StationRecipeDef>(baseUrl, key, 'recipe_catalog?is_published=eq.true'),
      fetchSupabaseTable<StationDef>(baseUrl, key, 'station_catalog?is_published=eq.true'),
    ]);
    if (materials.length >= 23 && recipes.length >= 23 && stations.length >= 5) {
      return { materials, recipes, stations, source: 'supabase' };
    }
  } catch {
    // Graceful offline/unmigrated-table fallback
  }
  return {
    materials: MATERIAL_CATALOG,
    recipes: RECIPE_CATALOG,
    stations: STATION_CATALOG,
    source: 'local',
  };
}
