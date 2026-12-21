import { DEFAULT_WORLD_TUNING } from './config/gameConfig';
import { MACHINE_DEFS } from './config/machines';
import { BAG_DEFS } from './config/upgrades';
import { PHASE1_ACTIVE_WASTE, WASTE_BY_ID } from './config/wasteCatalog';
import type { PhysicalPileStore } from './pileStore';
import type {
  BagId,
  ComposterMode,
  GameState,
  HazardWarning,
  MachineId,
  NearbyTrashCandidate,
  PickupRejectReason,
  ProcessingRecipe,
  ToolId,
  WasteGroup,
  WasteItemDef,
  WorldTrashNode,
  WorldTuningConfig,
} from './types';

export interface PickupEvaluation {
  allowed: boolean;
  reason?: PickupRejectReason;
  staminaCost: number;
  triggersRecoil: boolean;
}

export interface SoldItemBreakdown {
  itemId: string;
  count: number;
  rp: number;
  kg: number;
  dirtyPenalty: boolean;
}

export interface LapakSellEvaluation {
  totalRp: number;
  totalKg: number;
  soldItems: SoldItemBreakdown[];
  dirtyPenaltyApplied: boolean;
  rejectedOrganicCount: number;
}

const BASE_MOVE_SPEED = 8.2;
const EXHAUSTED_SPEED_MULTIPLIER = 0.35;
const BASE_PICKUP_RADIUS = 2.1;
const BASE_NEARBY_RADIUS = 3.2;
const HOOK_NEARBY_RADIUS_STEP = 0.55;
const MAGNET_NEARBY_RADIUS_STEP = 1.35;
const DIRTY_SELL_MULTIPLIER = 0.4; // -60% penalty for unwashed Dirty items

export function getVehicleCapacityMultiplier(tools: Partial<Record<ToolId, number>>): number {
  if ((tools.mini_dump_truck ?? 0) >= 1) return 20;
  if ((tools.pickup_truck ?? 0) >= 1) return 10;
  if ((tools.motor_cart ?? 0) >= 1) return 5;
  if ((tools.cargo_bike ?? 0) >= 1) return 3.5;
  if ((tools.handcart ?? 0) >= 1) return 2.5;
  return 1;
}

export function getBagCapacity(state: GameState, bagId: BagId): number {
  const level = state.bags[bagId] ?? 0;
  if (level <= 0) {
    return bagId === 'bag_plastic' ? 1 : 0;
  }
  const def = BAG_DEFS[bagId];
  const idx = Math.min(level - 1, def.capacitiesByLevel.length - 1);
  return Math.floor(def.capacitiesByLevel[idx] * getVehicleCapacityMultiplier(state.tools));
}

export function getBagUsedCount(state: GameState, bagId: BagId): number {
  let used = 0;
  for (const entry of Object.values(state.inventory)) {
    if (entry.count <= 0) continue;
    const item = WASTE_BY_ID[entry.itemId];
    if (item && item.bagId === bagId) {
      used += entry.count;
    }
  }
  return used;
}

export function getPlayerMoveSpeed(state: GameState): number {
  const bootsLevel = Math.min(3, state.tools.safety_boots ?? 0);
  const bootsBonus = bootsLevel * 0.2; // +20% / +40% / +60%
  let speed = BASE_MOVE_SPEED * (1 + bootsBonus);
  if ((state.tools.mini_dump_truck ?? 0) >= 1) speed = Math.max(speed, 32);
  else if ((state.tools.pickup_truck ?? 0) >= 1) speed = Math.max(speed, 26);
  else if ((state.tools.motor_cart ?? 0) >= 1) speed = Math.max(speed, 18);
  else if ((state.tools.cargo_bike ?? 0) >= 1) speed = Math.max(speed, 12);
  if (state.player.exhaustedTimerSec > 0) {
    speed *= EXHAUSTED_SPEED_MULTIPLIER;
  }
  return speed;
}

export function getPickupRadius(state: GameState, item?: WasteItemDef): number {
  let radius = BASE_PICKUP_RADIUS + (state.tools.sorting_hook ?? 0) * 0.6;
  if (item && item.tags.includes('Metallic')) {
    radius += (state.tools.hand_magnet ?? 0) * 1.4;
  }
  return radius;
}

export function getEffectiveMaxStamina(
  state: GameState,
  tuning: WorldTuningConfig = DEFAULT_WORLD_TUNING,
): number {
  const fatigue = state.player.fatiguePenalty ?? 0;
  const injury = state.player.injuryPenalty ?? 0;
  return Math.max(tuning.minEffectiveMaxStamina, state.player.maxStamina - fatigue - injury);
}

/**
 * Computes current real seconds per 24 in-game hours.
 * Starts at 1:1 real-time (`baseDayDurationSec = 86400` = 24 real hours, 1 truck per day)
 * and linearly scales down to `minDayDurationSec = 57600` (16 real hours) when all 18
 * Tier 1 + Tier 2 items (5 bags + 8 tools + 5 machines) are owned.
 */
export function computeCurrentDayDurationSec(
  state: GameState,
  tuning: WorldTuningConfig = DEFAULT_WORLD_TUNING,
): number {
  const baseDay = tuning.baseDayDurationSec ?? 86400;
  const minDay = tuning.minDayDurationSec ?? 57600;

  let ownedCount = 0;
  for (const lv of Object.values(state.bags)) {
    if ((lv ?? 0) >= 1) ownedCount++;
  }
  for (const lv of Object.values(state.tools)) {
    if ((lv ?? 0) >= 1) ownedCount++;
  }
  for (const machine of Object.values(state.machines)) {
    if ((machine?.level ?? 0) >= 1) ownedCount++;
  }

  const equipmentProgress = Math.max(0, Math.min(1, ownedCount / 18));
  const raw = Math.round(baseDay - equipmentProgress * (baseDay - minDay));
  return Math.max(minDay, Math.min(baseDay, raw));
}

export function evaluatePickup(state: GameState, item: WasteItemDef): PickupEvaluation {
  if (state.player.exhaustedTimerSec > 0) {
    return {
      allowed: false,
      reason: 'EXHAUSTED',
      staminaCost: 0,
      triggersRecoil: false,
    };
  }

  if (item.tags.includes('Toxic')) {
    return {
      allowed: false,
      reason: 'TOXIC_BLOCKED',
      staminaCost: 0,
      triggersRecoil: false,
    };
  }

  // Bare-hands rule: when bag_plastic is Lv.0, only #9 plastic_pet_clear can be held (max 1)
  if (item.bagId === 'bag_plastic' && (state.bags.bag_plastic ?? 0) === 0) {
    if (item.id !== 'plastic_pet_clear') {
      return {
        allowed: false,
        reason: 'BARE_HANDS_ONLY_PET',
        staminaCost: 0,
        triggersRecoil: false,
      };
    }
  } else if ((state.bags[item.bagId] ?? 0) <= 0) {
    return {
      allowed: false,
      reason: 'BAG_LOCKED',
      staminaCost: 0,
      triggersRecoil: false,
    };
  }

  const capacity = getBagCapacity(state, item.bagId);
  const used = getBagUsedCount(state, item.bagId);
  if (used >= capacity) {
    return {
      allowed: false,
      reason: 'BAG_FULL',
      staminaCost: 0,
      triggersRecoil: false,
    };
  }

  const hasFullApd = (state.tools.apd_full ?? 0) >= 1;
  let staminaCost = 0;
  let triggersRecoil = false;

  if (item.tags.includes('Sharp') && !hasFullApd && (state.tools.cutproof_gloves ?? 0) === 0) {
    staminaCost += 28;
    triggersRecoil = true;
  }

  if (item.tags.includes('Dirty') && !hasFullApd) {
    staminaCost += (state.tools.rubber_gloves ?? 0) >= 1 ? 2 : 8;
  }

  return {
    allowed: true,
    staminaCost,
    triggersRecoil,
  };
}

export function getNearbyTrashItems(
  state: GameState,
  x: number,
  z: number,
  radius?: number,
): NearbyTrashCandidate[] {
  const sortingHookLv = state.tools.sorting_hook ?? 0;
  const handMagnetLv = state.tools.hand_magnet ?? 0;
  const hasHookPro = sortingHookLv >= 2;
  const hasMagnet = handMagnetLv >= 1;
  const hasCutproof = (state.tools.cutproof_gloves ?? 0) >= 1;
  const hasRubber = (state.tools.rubber_gloves ?? 0) >= 1;
  const hasFullApd = (state.tools.apd_full ?? 0) >= 1;

  const baseRadius = radius ?? BASE_NEARBY_RADIUS + sortingHookLv * HOOK_NEARBY_RADIUS_STEP;
  const candidates: NearbyTrashCandidate[] = [];

  for (const node of state.worldTrash) {
    const item = WASTE_BY_ID[node.itemId];
    if (!item) continue;

    const isMetallic = item.tags.includes('Metallic');
    const effectiveRadius =
      hasMagnet && isMetallic ? baseRadius + handMagnetLv * MAGNET_NEARBY_RADIUS_STEP : baseRadius;

    const distance = Math.hypot(node.x - x, node.z - z);
    if (distance > effectiveRadius) continue;

    const evaluation = evaluatePickup(state, item);

    let hazardWarning: HazardWarning = null;
    if (item.tags.includes('Toxic')) {
      hazardWarning = 'toxic';
    } else if (item.tags.includes('Sharp') && !hasCutproof && !hasFullApd) {
      hazardWarning = 'sharp';
    } else if (item.tags.includes('Dirty') && !hasRubber && !hasFullApd) {
      hazardWarning = 'dirty';
    }

    const prioritized = evaluation.allowed && (hasHookPro || (hasMagnet && isMetallic));

    candidates.push({
      node,
      item,
      distance,
      canPick: evaluation.allowed,
      ...(evaluation.reason ? { blockReason: evaluation.reason } : {}),
      hazardWarning,
      prioritized,
    });
  }

  candidates.sort((a, b) => {
    if (a.prioritized !== b.prioritized) {
      return a.prioritized ? -1 : 1;
    }
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    return a.node.uid.localeCompare(b.node.uid);
  });

  return candidates;
}

export function getNearbyTrashFromPile(
  state: GameState,
  pile: PhysicalPileStore,
  x: number,
  z: number,
  radius?: number,
): NearbyTrashCandidate[] {
  const sortingHookLv = state.tools.sorting_hook ?? 0;
  const handMagnetLv = state.tools.hand_magnet ?? 0;
  const hasHookPro = sortingHookLv >= 2;
  const hasMagnet = handMagnetLv >= 1;
  const hasCutproof = (state.tools.cutproof_gloves ?? 0) >= 1;
  const hasRubber = (state.tools.rubber_gloves ?? 0) >= 1;
  const hasFullApd = (state.tools.apd_full ?? 0) >= 1;

  const baseRadius = radius ?? BASE_NEARBY_RADIUS + sortingHookLv * HOOK_NEARBY_RADIUS_STEP;
  const searchRadius = hasMagnet
    ? baseRadius + handMagnetLv * MAGNET_NEARBY_RADIUS_STEP
    : baseRadius;

  const nearbyIndices = pile.queryNearbyIndices(x, z, searchRadius, 64);
  const candidates: NearbyTrashCandidate[] = [];

  for (let i = 0; i < nearbyIndices.length; i++) {
    const idx = nearbyIndices[i];
    if (pile.alive[idx] === 0) continue;

    const item = PHASE1_ACTIVE_WASTE[pile.typeIdx[idx]];
    if (!item) continue;

    const isMetallic = item.tags.includes('Metallic');
    const effectiveRadius =
      hasMagnet && isMetallic ? baseRadius + handMagnetLv * MAGNET_NEARBY_RADIUS_STEP : baseRadius;

    const px = pile.x[idx];
    const py = pile.y[idx];
    const pz = pile.z[idx];
    const distance = Math.hypot(px - x, pz - z);
    if (distance > effectiveRadius) continue;

    const evaluation = evaluatePickup(state, item);

    let hazardWarning: HazardWarning = null;
    if (item.tags.includes('Toxic')) {
      hazardWarning = 'toxic';
    } else if (item.tags.includes('Sharp') && !hasCutproof && !hasFullApd) {
      hazardWarning = 'sharp';
    } else if (item.tags.includes('Dirty') && !hasRubber && !hasFullApd) {
      hazardWarning = 'dirty';
    }

    const prioritized = evaluation.allowed && (hasHookPro || (hasMagnet && isMetallic));

    const node: WorldTrashNode = {
      uid: pile.getUid(idx),
      itemId: item.id,
      x: px,
      y: py,
      z: pz,
      rotY: pile.rotY[idx],
      scale: pile.scale[idx],
    };

    candidates.push({
      node,
      item,
      distance,
      canPick: evaluation.allowed,
      ...(evaluation.reason ? { blockReason: evaluation.reason } : {}),
      hazardWarning,
      prioritized,
    });
  }

  candidates.sort((a, b) => {
    if (a.prioritized !== b.prioritized) {
      return a.prioritized ? -1 : 1;
    }
    if (a.distance !== b.distance) {
      return a.distance - b.distance;
    }
    return a.node.uid.localeCompare(b.node.uid);
  });

  return candidates;
}

export function evaluateLapakSell(
  state: GameState,
  mode: 'clean_only' | 'all' | 'group',
  group?: WasteGroup,
): LapakSellEvaluation {
  let totalRp = 0;
  let totalKg = 0;
  let dirtyPenaltyApplied = false;
  let rejectedOrganicCount = 0;
  const soldItems: SoldItemBreakdown[] = [];

  for (const entry of Object.values(state.inventory)) {
    if (entry.count <= 0) continue;
    const item = WASTE_BY_ID[entry.itemId];
    if (!item) continue;

    if (mode === 'group' && group && item.group !== group) {
      continue;
    }

    if (!item.tags.includes('Recyclable')) {
      if (item.tags.includes('Organic')) {
        rejectedOrganicCount += entry.count;
      }
      continue;
    }

    const isDirtyItem = item.tags.includes('Dirty');
    const washedCount = isDirtyItem ? Math.min(Math.max(0, entry.washedCount), entry.count) : entry.count;
    const unwashedCount = entry.count - washedCount;

    let sellCleanCount = 0;
    let sellUnwashedCount = 0;

    if (mode === 'clean_only') {
      if (isDirtyItem) {
        if (washedCount <= 0) continue;
        sellCleanCount = washedCount;
      } else {
        sellCleanCount = entry.count;
      }
    } else {
      sellCleanCount = washedCount;
      sellUnwashedCount = unwashedCount;
    }

    const sellCount = sellCleanCount + sellUnwashedCount;
    if (sellCount <= 0) continue;

    const surgeMult =
      state.clock?.dailySurgeGroup && state.clock.dailySurgeGroup === item.group
        ? (state.clock.dailySurgeMultiplier ?? 1)
        : 1;
    const unitBaseRp = item.baseRawRpPerKg * item.unitWeightKg;
    const itemRp = Math.round(
      (sellCleanCount * unitBaseRp + sellUnwashedCount * unitBaseRp * DIRTY_SELL_MULTIPLIER) *
        surgeMult,
    );
    const itemKg = sellCount * item.unitWeightKg;
    const dirtyPenalty = sellUnwashedCount > 0;

    if (dirtyPenalty) {
      dirtyPenaltyApplied = true;
    }

    soldItems.push({
      itemId: item.id,
      count: sellCount,
      rp: itemRp,
      kg: itemKg,
      dirtyPenalty,
    });

    totalRp += itemRp;
    totalKg += itemKg;
  }

  return {
    totalRp,
    totalKg,
    soldItems,
    dirtyPenaltyApplied,
    rejectedOrganicCount,
  };
}

export function evaluateMachineCompatibility(
  item: WasteItemDef,
  machineId: MachineId,
  composterMode?: ComposterMode,
): ProcessingRecipe | null {
  const def = MACHINE_DEFS[machineId];
  if (!def) return null;

  // Layer 1: Tag constraints
  const hasRequiredTag = def.requireAnyTags.some((tag) => item.tags.includes(tag));
  if (!hasRequiredTag) return null;

  const hasExcludedTag = def.excludeTags.some((tag) => item.tags.includes(tag));
  if (hasExcludedTag) return null;

  // Layer 2: Declarative item recipe lookup
  const targetMode = machineId === 'composter' ? (composterMode ?? 'compost') : undefined;
  const recipe = item.recipes.find((r) => {
    if (r.machineId !== machineId) return false;
    if (machineId === 'composter') {
      return r.mode === undefined || r.mode === targetMode;
    }
    return true;
  });

  return recipe ?? null;
}
