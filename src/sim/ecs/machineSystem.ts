import { MATERIAL_BY_ID } from '../config/materialCatalog';
import {
  RECIPES_BY_STATION_ID,
  RECIPE_BY_ID,
  type StationRecipeDef,
} from '../config/recipeCatalog';
import { STATION_BY_ID, STATION_IDS } from '../config/stationCatalog';
import type { SimEvent, WasteGroup } from '../types';
import { addMassToPort, getPortFreeKg, removeMassFromPort } from './facilityWorld';
import type { FacilityEcsWorld, MachineInstance, PendingOutputStack } from './types';

const MASS_EPSILON = 1e-6;

export const MANUAL_NGULI_BOOST_MULT = 1.6;
export const RAIN_WASHER_BOOST_MULT = 1.25;

const WASHER_STATION_IDS: ReadonlySet<string> = new Set([
  'plastic_washer',
  'glass_cullet_washer',
]);

export interface StepMachinesOptions {
  dailySurgeGroup?: WasteGroup;
  dailySurgeMultiplier?: number;
  /** Phase G1: Station receiving manual [E] nguli effort (+60% speed). */
  manualBoostStationId?: string | null;
  manualBoostMultiplier?: number;
  /** Phase G3: Weather speed multiplier applied to washer stations (1.25 during heavy rain). */
  weatherWasherMultiplier?: number;
}

export interface StepMachinesResult {
  events: SimEvent[];
  deltaRupiah: number;
  deltaEnvironmentScore: number;
}

export function getStationSpeedMultiplier(level: number): number {
  if (level <= 0) return 1;
  return 1 + (level - 1) * 0.35;
}

/**
 * Finds the first recipe for `machine` whose mode matches (when station defines modes)
 * and whose required inputs are all present in `machine.inbound.stacks`.
 */
export function findMatchingRecipe(machine: MachineInstance): StationRecipeDef | null {
  const def = STATION_BY_ID[machine.stationId];
  const recipes = RECIPES_BY_STATION_ID[machine.stationId];
  const activeMode = def.modes ? (machine.activeMode ?? def.modes[0]) : undefined;

  for (let i = 0; i < recipes.length; i++) {
    const recipe = recipes[i];
    if (activeMode !== undefined && recipe.mode !== undefined && recipe.mode !== activeMode) {
      continue;
    }

    let canRun = true;
    for (let j = 0; j < recipe.inputs.length; j++) {
      const ing = recipe.inputs[j];
      const available = machine.inbound.stacks[ing.materialId] ?? 0;
      if (available + MASS_EPSILON < ing.kg) {
        canRun = false;
        break;
      }
    }
    if (canRun) return recipe;
  }

  return null;
}

function sumPendingKg(pending: readonly PendingOutputStack[]): number {
  let total = 0;
  for (let i = 0; i < pending.length; i++) {
    total += pending[i].kg;
  }
  return total;
}

function flushPendingOutputs(
  machine: MachineInstance,
  events: SimEvent[],
): { flushed: boolean; deltaRp: number; deltaEnv: number } {
  const neededKg = sumPendingKg(machine.pendingOutputs);
  if (neededKg <= MASS_EPSILON) {
    machine.pendingOutputs = [];
    machine.pendingEnvironmentDelta = 0;
    machine.pendingSubsidyRp = 0;
    machine.activeRecipeId = null;
    machine.progressSec = 0;
    machine.totalSec = 0;
    machine.status = 'IDLE';
    return { flushed: true, deltaRp: 0, deltaEnv: 0 };
  }

  if (getPortFreeKg(machine.outbound) + MASS_EPSILON < neededKg) {
    return { flushed: false, deltaRp: 0, deltaEnv: 0 };
  }

  const recipeId = machine.activeRecipeId ?? '';
  const outputs = machine.pendingOutputs.map((p) => ({ materialId: p.materialId, kg: p.kg }));
  for (let i = 0; i < outputs.length; i++) {
    addMassToPort(machine.outbound, outputs[i].materialId, outputs[i].kg);
  }

  const deltaRp = machine.pendingSubsidyRp;
  const deltaEnv = machine.pendingEnvironmentDelta;

  machine.pendingOutputs = [];
  machine.pendingEnvironmentDelta = 0;
  machine.pendingSubsidyRp = 0;
  machine.activeRecipeId = null;
  machine.progressSec = 0;
  machine.totalSec = 0;
  machine.status = 'IDLE';

  events.push({
    type: 'STATION_BATCH_COMPLETED',
    stationId: machine.stationId,
    recipeId,
    outputs,
    subsidyRp: deltaRp,
    environmentScoreDelta: deltaEnv,
  });

  return { flushed: true, deltaRp, deltaEnv };
}

/**
 * Advances all 22 facility stations by `dtSec` using strict physical I/O buffers.
 * Never destroys mass: when outbound pad is full, outputs are held in `pendingOutputs`
 * and the station enters `OUTPUT_BLOCKED` until players/workers clear outbound space.
 */
export function stepMachines(
  world: FacilityEcsWorld,
  dtSec: number,
  options: StepMachinesOptions = {},
): StepMachinesResult {
  const events: SimEvent[] = [];
  let deltaRupiah = 0;
  let deltaEnvironmentScore = 0;

  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;

  for (let i = 0; i < STATION_IDS.length; i++) {
    const stationId = STATION_IDS[i];
    const machine = world.machines[stationId];
    if (machine.level <= 0 || machine.status === 'LOCKED' || machine.status === 'NO_POWER') {
      continue;
    }

    // 1. Recover from OUTPUT_BLOCKED as soon as outbound has room
    if (machine.status === 'OUTPUT_BLOCKED') {
      const res = flushPendingOutputs(machine, events);
      if (res.flushed) {
        deltaRupiah += res.deltaRp;
        deltaEnvironmentScore += res.deltaEnv;
      } else {
        continue;
      }
    }

    // 2. Start a new batch if IDLE and inbound meets batch threshold
    if (machine.status === 'IDLE') {
      const recipe = findMatchingRecipe(machine);
      if (!recipe) continue;

      for (let j = 0; j < recipe.inputs.length; j++) {
        const ing = recipe.inputs[j];
        removeMassFromPort(machine.inbound, ing.materialId, ing.kg);
      }

      const speedMult = getStationSpeedMultiplier(machine.level);
      machine.activeRecipeId = recipe.id;
      machine.progressSec = 0;
      machine.totalSec = recipe.baseDurationSec / speedMult;
      machine.status = 'PROCESSING';
    }

    // 3. Advance active batch processing
    if (machine.status === 'PROCESSING' && safeDt > 0) {
      let dtMult = 1;
      if (options.manualBoostStationId === stationId) {
        dtMult *= options.manualBoostMultiplier ?? MANUAL_NGULI_BOOST_MULT;
      }
      if (
        options.weatherWasherMultiplier !== undefined &&
        options.weatherWasherMultiplier !== 1 &&
        WASHER_STATION_IDS.has(stationId)
      ) {
        dtMult *= options.weatherWasherMultiplier;
      }
      machine.progressSec += safeDt * dtMult;
      if (machine.progressSec + MASS_EPSILON < machine.totalSec) {
        continue;
      }

      const recipe = machine.activeRecipeId ? RECIPE_BY_ID[machine.activeRecipeId] : undefined;
      if (!recipe) {
        machine.status = 'IDLE';
        machine.activeRecipeId = null;
        machine.progressSec = 0;
        machine.totalSec = 0;
        continue;
      }

      const inputKg = recipe.inputs.reduce((sum, ing) => sum + ing.kg, 0);
      machine.totalProcessedKg += inputKg;

      const envDelta = recipe.environmentScoreDelta ?? 0;
      const subsidyRp = recipe.subsidyRpPerBatch ?? 0;
      const outputs: PendingOutputStack[] = recipe.outputs.map((out) => ({
        materialId: out.materialId,
        kg: out.kg,
      }));

      if (machine.autoSellOutput) {
        let soldRp = 0;
        for (let k = 0; k < outputs.length; k++) {
          const mat = MATERIAL_BY_ID[outputs[k].materialId];
          if (!mat) continue;
          const surgeMult =
            options.dailySurgeGroup && mat.group === options.dailySurgeGroup
              ? (options.dailySurgeMultiplier ?? 1)
              : 1;
          soldRp += Math.round(outputs[k].kg * mat.marketRpPerKg * surgeMult);
        }

        deltaRupiah += soldRp + subsidyRp;
        deltaEnvironmentScore += envDelta;
        machine.activeRecipeId = null;
        machine.progressSec = 0;
        machine.totalSec = 0;
        machine.status = 'IDLE';

        events.push({
          type: 'STATION_BATCH_COMPLETED',
          stationId,
          recipeId: recipe.id,
          outputs,
          subsidyRp,
          environmentScoreDelta: envDelta,
          autoSoldRp: soldRp,
        });
        continue;
      }

      const totalOutputKg = sumPendingKg(outputs);
      if (getPortFreeKg(machine.outbound) + MASS_EPSILON >= totalOutputKg) {
        for (let k = 0; k < outputs.length; k++) {
          addMassToPort(machine.outbound, outputs[k].materialId, outputs[k].kg);
        }
        deltaRupiah += subsidyRp;
        deltaEnvironmentScore += envDelta;
        machine.activeRecipeId = null;
        machine.progressSec = 0;
        machine.totalSec = 0;
        machine.status = 'IDLE';

        events.push({
          type: 'STATION_BATCH_COMPLETED',
          stationId,
          recipeId: recipe.id,
          outputs,
          subsidyRp,
          environmentScoreDelta: envDelta,
        });
      } else {
        // Hold all outputs safely until outbound space opens (zero mass loss!)
        machine.pendingOutputs = outputs;
        machine.pendingEnvironmentDelta = envDelta;
        machine.pendingSubsidyRp = subsidyRp;
        machine.progressSec = machine.totalSec;
        machine.status = 'OUTPUT_BLOCKED';

        events.push({
          type: 'STATION_OUTPUT_BLOCKED',
          stationId,
          recipeId: recipe.id,
          blockedKg: totalOutputKg,
        });
      }
    }
  }

  return { events, deltaRupiah, deltaEnvironmentScore };
}
