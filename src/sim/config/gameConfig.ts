import type { GameConfig, WorldTuningConfig } from '../types';
import { DEFAULT_HEALING_ITEMS } from './healing';
import { DEFAULT_WASTE_TAGS } from './tagCatalog';
import { WASTE_CATALOG } from './wasteCatalog';

export const DEFAULT_WORLD_TUNING: WorldTuningConfig = {
  truckIntervalSec: 90,
  truckDumpTons: 7,
  initialMountainKg: 0, // Computed live from actual sum of real physical trash objects
  baseDayDurationSec: 86400, // 24 real hours (1:1 real-time day cycle at start; 1 truck per day)
  minDayDurationSec: 57600, // 16 real hours when all Tier 1 + Tier 2 equipment & machines are owned
  daySpeedProgressionScale: 0.0006,
  gravity: -38,
  variantCount: 4,
  sizeScaleMin: 1.0,
  sizeScaleMax: 4.0,
  fatiguePerPickup: 1.6,
  fatiguePerMoveMeter: 0.14,
  fatigueMaxCapPenalty: 62,
  minEffectiveMaxStamina: 35,
  sharpInjuryPenalty: 18,
  sharpLockedInjuryPenalty: 12,
  maxInjuryPenalty: 65,
  sinkTriggerChancePerSec: 0.09,
  sinkMinDepthMeters: 1.15,
  sinkBasePressesNeeded: 6,
  sinkInjuryPerSec: 4.5,
  sinkSharpMultiplier: 1.9,
  sinkCooldownSec: 8,
  spatialGridCellSize: 1.45,
  verletSubsteps: 2,
  particleRadius: 0.36,
  sleepVelocityThreshold: 0.045,
  activePileTargetCount: 550000,
  enableFrustumCulling: true,
  enableOcclusionCulling: true,
  enableDistanceCulling: false,
  enableBackfaceCulling: true,
  enablePhysicsCulling: true,
  enableTickThrottling: false,
  distanceCullRadius: 160,
  physicsCullRadius: 52,
  enableHlod: true,
  hlodDetailRadius: 200,
  hlodProxyRadius: 500,
  activeChunkLoadRadius: 28,
  activeChunkUnloadRadius: 38,
  heightfieldDensityKgPerM3: 700,
  enableDepletableHlod: true,
  debugSecretKey: 'aduhai',
};

export const DEFAULT_GAME_CONFIG: GameConfig = {
  version: 1,
  source: 'local',
  wasteTags: DEFAULT_WASTE_TAGS,
  wasteItems: WASTE_CATALOG,
  healingItems: DEFAULT_HEALING_ITEMS,
  worldTuning: DEFAULT_WORLD_TUNING,
  assetOverrides: [],
};

/**
 * Pure TypeScript validator that merges remote Supabase config with local defaults
 * so missing fields can never crash the simulation. Safeguards Option B core rendering
 * toggles (`enableBackfaceCulling`, `enableHlod`, `enableDepletableHlod`) against legacy
 * remote `false` rows.
 */
export function validateGameConfig(partial?: Partial<GameConfig> | null): GameConfig {
  if (!partial) return DEFAULT_GAME_CONFIG;

  const mergedTuning: WorldTuningConfig = {
    ...DEFAULT_WORLD_TUNING,
    ...(partial.worldTuning ?? {}),
    // Safeguard: Option B architecture always keeps FrontSide backface culling & depletable HLOD ON
    enableBackfaceCulling: true,
    enableHlod: true,
    enableDepletableHlod: true,
    debugSecretKey:
      typeof partial.worldTuning?.debugSecretKey === 'string' &&
      partial.worldTuning.debugSecretKey.trim().length > 0
        ? partial.worldTuning.debugSecretKey.trim()
        : DEFAULT_WORLD_TUNING.debugSecretKey,
  };

  return {
    version: typeof partial.version === 'number' && partial.version > 0 ? partial.version : 1,
    source: partial.source === 'supabase' ? 'supabase' : 'local',
    wasteTags:
      Array.isArray(partial.wasteTags) && partial.wasteTags.length > 0
        ? partial.wasteTags
        : DEFAULT_WASTE_TAGS,
    wasteItems:
      Array.isArray(partial.wasteItems) && partial.wasteItems.length > 0
        ? partial.wasteItems
        : WASTE_CATALOG,
    healingItems:
      Array.isArray(partial.healingItems) && partial.healingItems.length > 0
        ? partial.healingItems
        : DEFAULT_HEALING_ITEMS,
    worldTuning: mergedTuning,
    assetOverrides: Array.isArray(partial.assetOverrides) ? partial.assetOverrides : [],
  };
}
