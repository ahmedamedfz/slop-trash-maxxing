import { MATERIAL_BY_ID } from './config/materialCatalog';
import { STATION_CATALOG } from './config/stationCatalog';
import type { FacilityEcsWorld } from './ecs/types';
import type { CarriedCargo, GameState, ToolId } from './types';

export const NGULI_HEAVY_KG = 15;
export const NGULI_FOOT_SPEED_MULT = 0.55; // -45% walk speed when hauling >= 15 kg bare-handed
export const NGULI_FOOT_FATIGUE_MULT = 2.0; // 2x fatigue drain when hauling >= 15 kg bare-handed

export const DLH_FINE_ENV_THRESHOLD = 50;
export const DLH_FINE_AMOUNT_RP = 25_000;
export const HAZARD_DECAY_PER_KG_SEC = 0.006;

export interface NguliEncumbranceStats {
  isHeavy: boolean;
  hasCart: boolean;
  speedMultiplier: number;
  fatigueMultiplier: number;
  maxCargoKg: number;
}

/**
 * Computes physical "nguli" encumbrance penalties when carrying bulky bales/drums/sacks.
 * Without a handcart or motor cart, hauling >= 15 kg cuts speed by 45% and doubles fatigue.
 */
export function computeNguliEncumbrance(
  cargo: CarriedCargo | null | undefined,
  tools: Partial<Record<ToolId, number>>,
): NguliEncumbranceStats {
  const hasDump = (tools.mini_dump_truck ?? 0) >= 1;
  const hasPickup = (tools.pickup_truck ?? 0) >= 1;
  const hasMotorCart = (tools.motor_cart ?? 0) >= 1;
  const hasBike = (tools.cargo_bike ?? 0) >= 1;
  const hasHandcart = (tools.handcart ?? 0) >= 1;
  const hasCart = hasDump || hasPickup || hasMotorCart || hasBike || hasHandcart;
  const maxCargoKg = hasDump ? 1200 : hasPickup ? 700 : hasMotorCart ? 350 : hasBike ? 200 : hasHandcart ? 120 : 35;

  if (!cargo || cargo.kg <= 0) {
    return {
      isHeavy: false,
      hasCart,
      speedMultiplier: 1,
      fatigueMultiplier: 1,
      maxCargoKg,
    };
  }

  const isHeavy = cargo.kg >= NGULI_HEAVY_KG;
  if (!isHeavy || hasCart) {
    return {
      isHeavy,
      hasCart,
      speedMultiplier: hasDump || hasPickup ? 1.0 : hasMotorCart ? 1.1 : 1.0,
      fatigueMultiplier: hasDump || hasPickup ? 0.0 : hasMotorCart ? 0.6 : hasBike ? 0.75 : hasHandcart ? 0.85 : 1.0,
      maxCargoKg,
    };
  }

  return {
    isHeavy: true,
    hasCart: false,
    speedMultiplier: NGULI_FOOT_SPEED_MULT,
    fatigueMultiplier: NGULI_FOOT_FATIGUE_MULT,
    maxCargoKg,
  };
}

/** Counts total un-neutralized hazardous (Group E / `hazardousIfStored`) kg in player inventory & ECS buffers. */
export function countStoredHazardousKg(
  state: GameState,
  world?: FacilityEcsWorld | null,
): number {
  let totalKg = 0;

  for (const itemId in state.inventory) {
    const entry = state.inventory[itemId];
    if (!entry || entry.count <= 0) continue;
    const mat = MATERIAL_BY_ID[itemId];
    if (mat?.hazardousIfStored) {
      totalKg += entry.count * mat.unitWeightKg;
    }
  }

  if (state.player.carriedCargo) {
    const mat = MATERIAL_BY_ID[state.player.carriedCargo.materialId];
    if (mat?.hazardousIfStored) {
      totalKg += state.player.carriedCargo.kg;
    }
  }

  if (world) {
    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const m = world.machines[STATION_CATALOG[i].id];
      for (const matId in m.outbound.stacks) {
        const mat = MATERIAL_BY_ID[matId];
        if (mat?.hazardousIfStored) totalKg += m.outbound.stacks[matId];
      }
    }
    for (const pileId in world.stagingPiles) {
      const pile = world.stagingPiles[pileId];
      for (const matId in pile.buffer.stacks) {
        const mat = MATERIAL_BY_ID[matId];
        if (mat?.hazardousIfStored) totalKg += pile.buffer.stacks[matId];
      }
    }
  }

  return totalKg;
}

export interface EnvironmentHazardResult {
  hazardousKg: number;
  scoreDelta: number;
  dlhFineTriggered: boolean;
  dlhFineRp: number;
}

/**
 * Evaluates EnvironmentHazardSystem: leaving toxic B3 items un-neutralized decays
 * `environmentScore`; dropping below `50` triggers a satiric DLH inspection fine (Rp 25.000).
 */
export function stepEnvironmentHazard(
  state: GameState,
  dtSec: number,
  world?: FacilityEcsWorld | null,
): EnvironmentHazardResult {
  if (dtSec <= 0) {
    return { hazardousKg: 0, scoreDelta: 0, dlhFineTriggered: false, dlhFineRp: 0 };
  }

  const hazardousKg = countStoredHazardousKg(state, world);
  if (hazardousKg <= 0.01) {
    return { hazardousKg: 0, scoreDelta: 0, dlhFineTriggered: false, dlhFineRp: 0 };
  }

  // Respirator & Hazmat Suit mitigate personal handling leak risk slightly
  const hasHazmatSuit = (state.tools.hazmat_suit ?? 0) >= 1 || (state.tools.apd_full ?? 0) >= 1;
  const mitigation = hasHazmatSuit ? 0.5 : (state.tools.respirator_mask ?? 0) >= 1 ? 0.75 : 1.0;
  const scoreDelta = -hazardousKg * HAZARD_DECAY_PER_KG_SEC * dtSec * mitigation;
  const prevScore = state.environmentScore;
  const nextScore = Math.max(0, prevScore + scoreDelta);

  const crossedFineThreshold =
    prevScore >= DLH_FINE_ENV_THRESHOLD && nextScore < DLH_FINE_ENV_THRESHOLD;
  const dlhFineRp = crossedFineThreshold ? Math.min(state.rupiah, DLH_FINE_AMOUNT_RP) : 0;

  return {
    hazardousKg,
    scoreDelta,
    dlhFineTriggered: crossedFineThreshold,
    dlhFineRp,
  };
}
