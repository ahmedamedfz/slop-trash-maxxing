import { DEFAULT_GAME_CONFIG } from './config/gameConfig';
import { HEALING_BY_ID } from './config/healing';
import {
  MACHINE_DEFS,
  MACHINE_IDS,
  getMachineHopperCapacity,
  getMachineSpeedMultiplier,
  getMachineValueMultiplier,
} from './config/machines';
import { MATERIAL_BY_ID } from './config/materialCatalog';
import { STATION_BY_ID } from './config/stationCatalog';
import { BAG_DEFS, MILESTONES, TOOL_DEFS } from './config/upgrades';
import { PHASE1_ACTIVE_WASTE, WASTE_BY_ID } from './config/wasteCatalog';
import {
  addMassToPort,
  getPortById,
  hydrateFacilityWorld,
  removeMassFromPort,
  serializeFacilityWorld,
  setMachineLevel,
} from './ecs/facilityWorld';
import { stepMachines } from './ecs/machineSystem';
import { computeNguliEncumbrance } from './nguliCargo';
import { TRASH_HEAPS, type TrashHeapDef } from './heapLayout';
import {
  computeCurrentDayDurationSec,
  evaluateLapakSell,
  evaluateMachineCompatibility,
  evaluatePickup,
  getEffectiveMaxStamina,
} from './tagEngine';

export { computeCurrentDayDurationSec };
import {
  SAVE_VERSION,
  type ActionBatchEntry,
  type BagId,
  type GameConfig,
  type GameState,
  type InventoryEntry,
  type MachineId,
  type MachineQueueItem,
  type MachineState,
  type SimAction,
  type SimEvent,
  type SinkTrapState,
  type ToolId,
  type WasteGroup,
  type WorldClockState,
  type WorldTrashNode,
  type WorldTuningConfig,
} from './types';

export interface SimStepResult {
  state: GameState;
  events: SimEvent[];
}

export interface NetRateStats {
  playerKgPerMin: number;
  inflowKgPerMin: number;
  netKgPerMin: number;
}

export interface SpawnTrashOptions {
  initial?: boolean;
  edgeDump?: boolean;
  rng?: () => number;
}

const TRUCK_ANIMATION_SEC = 10;
const TRUCK_SPAWN_COUNT = 28;
const ACTIVE_PILE_MIN_X = -12.5;
const ACTIVE_PILE_MAX_X = 8.0;
const ACTIVE_PILE_MIN_Z = -10.5;
const ACTIVE_PILE_MAX_Z = -1.6;
const TRUCK_DUMP_MIN_X = -12.5;
const TRUCK_DUMP_MAX_X = 2.5;
const TRUCK_DUMP_MIN_Z = -6.5;
const TRUCK_DUMP_MAX_Z = -1.6;
const MAX_ACTION_BATCH = 100;
const BASE_STAMINA_REGEN_PER_SEC = 14;
const EXHAUSTED_DURATION_SEC = 2.0;
const RECOIL_DURATION_SEC = 0.45;
const DIRTY_FEEDBACK_DURATION_SEC = 2.5;
const SHARP_REJECT_STAMINA_HIT = 14;
const MORNING_TRUCK_HOUR = 6.0;
const INITIAL_TIME_OF_DAY_HOURS = 8.5;
const MAX_OFFLINE_TRUCK_CATCHUP = 5;
const SURGE_GROUPS: readonly WasteGroup[] = ['A', 'B', 'C', 'D'];
const SURGE_MULTIPLIERS: readonly number[] = [1.55, 1.65, 1.75, 1.6, 1.8, 1.5, 1.7];

function computeDailySurge(dayNumber: number): { group: WasteGroup; multiplier: number } {
  const safeDay = Math.max(1, Math.floor(dayNumber));
  // Day 1 -> index 2 ('C'), Day 2 -> 'D', Day 3 -> 'A', Day 4 -> 'B', ...
  const group = SURGE_GROUPS[(safeDay + 1) % SURGE_GROUPS.length];
  const multiplier = SURGE_MULTIPLIERS[(safeDay - 1) % SURGE_MULTIPLIERS.length];
  return { group, multiplier };
}

function normalizeHours(hours: number): number {
  return ((hours % 24) + 24) % 24;
}

export function computeSecUntilNextMorningTruck(
  timeOfDayHours: number,
  currentDayDurationSec: number,
): number {
  const h = normalizeHours(timeOfDayHours);
  const hoursUntil6 = h < MORNING_TRUCK_HOUR ? MORNING_TRUCK_HOUR - h : 24 - h + MORNING_TRUCK_HOUR;
  const effectiveHours = hoursUntil6 <= 0 ? 24 : hoursUntil6;
  return (effectiveHours / 24) * currentDayDurationSec;
}

function countMorningCrossings(prevHours: number, deltaHours: number): number {
  if (deltaHours <= 0) return 0;
  const shiftedPrev = normalizeHours(prevHours - MORNING_TRUCK_HOUR);
  return Math.floor((shiftedPrev + deltaHours) / 24);
}

function createInitialClock(
  tuning: WorldTuningConfig,
  nowMs: number = Date.now(),
): WorldClockState {
  const baseDay = tuning.baseDayDurationSec ?? 86400;
  return {
    dayNumber: 1,
    timeOfDayHours: INITIAL_TIME_OF_DAY_HOURS,
    currentDayDurationSec: baseDay,
    lastWallClockMs: nowMs,
    dailySurgeGroup: 'C',
    dailySurgeMultiplier: 1.55,
  };
}

let trashUidCounter = 1;

const PHASE1_SPAWN_WEIGHTS: ReadonlyArray<{ itemId: string; weight: number }> = [
  { itemId: 'plastic_pet_clear', weight: 20 },
  { itemId: 'paper_cardboard', weight: 14 },
  { itemId: 'plastic_pet_dirty', weight: 14 },
  { itemId: 'organic_veg', weight: 12 },
  { itemId: 'plastic_sachet', weight: 10 },
  { itemId: 'textile_clothes', weight: 7 },
  { itemId: 'metal_aluminum', weight: 7 },
  { itemId: 'organic_bone', weight: 6 },
  { itemId: 'metal_iron', weight: 5 },
  { itemId: 'glass_shards', weight: 5 },
];

const NON_PET_SPAWN_WEIGHTS = PHASE1_SPAWN_WEIGHTS.filter(
  (entry) => entry.itemId !== 'plastic_pet_clear',
);
const TOTAL_SPAWN_WEIGHT = PHASE1_SPAWN_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);
const TOTAL_NON_PET_WEIGHT = NON_PET_SPAWN_WEIGHTS.reduce((sum, entry) => sum + entry.weight, 0);

const FRONT_HEAPS: readonly TrashHeapDef[] = TRASH_HEAPS.filter((h) =>
  ['heap_center_front', 'heap_left_front', 'heap_right_front', 'heap_dump_spill'].includes(h.id),
);

const DUMP_HEAPS: readonly TrashHeapDef[] = (() => {
  const spill = TRASH_HEAPS.find((h) => h.id === 'heap_dump_spill');
  const left = TRASH_HEAPS.find((h) => h.id === 'heap_left_front');
  const center = TRASH_HEAPS.find((h) => h.id === 'heap_center_front');
  const list: TrashHeapDef[] = [];
  if (spill) list.push(spill, spill);
  if (left) list.push(left);
  if (center) list.push(center);
  return list.length > 0 ? list : TRASH_HEAPS;
})();

function pickWeightedItem(
  table: ReadonlyArray<{ itemId: string; weight: number }>,
  totalWeight: number,
  rng: () => number,
): string {
  let roll = rng() * totalWeight;
  for (const entry of table) {
    roll -= entry.weight;
    if (roll <= 0) return entry.itemId;
  }
  return PHASE1_ACTIVE_WASTE[0].id;
}

function pickWeightedPhase1ItemId(rng: () => number): string {
  return pickWeightedItem(PHASE1_SPAWN_WEIGHTS, TOTAL_SPAWN_WEIGHT, rng);
}

function pickWeightedNonPetItemId(rng: () => number): string {
  return pickWeightedItem(NON_PET_SPAWN_WEIGHTS, TOTAL_NON_PET_WEIGHT, rng);
}

function clampValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function sampleHeapPosition(
  heap: TrashHeapDef,
  rng: () => number,
  edgeDump: boolean,
): { x: number; y: number; z: number } {
  const angle = rng() * Math.PI * 2;
  const radial = Math.pow(rng(), 0.6) * 1.05;
  const rawX = heap.x + Math.cos(angle) * heap.radiusX * radial;
  const rawZ = heap.z + Math.sin(angle) * heap.radiusZ * radial;
  const minX = edgeDump ? TRUCK_DUMP_MIN_X : ACTIVE_PILE_MIN_X;
  const maxX = edgeDump ? TRUCK_DUMP_MAX_X : ACTIVE_PILE_MAX_X;
  const minZ = edgeDump ? TRUCK_DUMP_MIN_Z : ACTIVE_PILE_MIN_Z;
  const maxZ = edgeDump ? TRUCK_DUMP_MAX_Z : ACTIVE_PILE_MAX_Z;

  const x = clampValue(rawX, minX, maxX);
  const z = clampValue(rawZ, minZ, maxZ);

  let y: number;
  if (edgeDump) {
    // Spawn above the west/center dumping zone so Verlet physics tumbles it down
    y = 2.2 + rng() * 1.4;
  } else {
    // Stacked initial y from 0.35..2.8 biased slightly deeper toward the mountain back
    const depthFactor = clampValue(
      (ACTIVE_PILE_MAX_Z - z) / (ACTIVE_PILE_MAX_Z - ACTIVE_PILE_MIN_Z),
      0,
      1,
    );
    y = 0.35 + (depthFactor * 0.55 + rng() * 0.45) * 2.45;
  }

  return {
    x: Math.round(x * 100) / 100,
    y: Math.round(y * 100) / 100,
    z: Math.round(z * 100) / 100,
  };
}

export function spawnTrashBatch(count: number, options: SpawnTrashOptions = {}): WorldTrashNode[] {
  const rng = options.rng ?? Math.random;
  const nodes: WorldTrashNode[] = [];
  const frontQuota = Math.floor(count * 0.55);

  for (let i = 0; i < count; i++) {
    let itemId: string;
    let heap: TrashHeapDef;

    if (options.edgeDump) {
      itemId = pickWeightedPhase1ItemId(rng);
      heap = DUMP_HEAPS[Math.floor(rng() * DUMP_HEAPS.length) % DUMP_HEAPS.length];
    } else if (options.initial) {
      if (i < 25) {
        // Guarantee ~20% clear PET mixed directly into front heaps among locked waste
        itemId = i % 5 === 0 ? 'plastic_pet_clear' : pickWeightedNonPetItemId(rng);
      } else {
        itemId = pickWeightedPhase1ItemId(rng);
      }

      if (i < frontQuota && FRONT_HEAPS.length > 0) {
        heap = FRONT_HEAPS[i % FRONT_HEAPS.length];
      } else {
        heap = TRASH_HEAPS[i % TRASH_HEAPS.length];
      }
    } else {
      itemId = pickWeightedPhase1ItemId(rng);
      heap = TRASH_HEAPS[Math.floor(rng() * TRASH_HEAPS.length) % TRASH_HEAPS.length];
    }

    const pos = sampleHeapPosition(heap, rng, Boolean(options.edgeDump));

    nodes.push({
      uid: `trash_${trashUidCounter++}`,
      itemId,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotY: rng() * Math.PI * 2,
      scale: 0.85 + rng() * 0.3,
    });
  }

  return nodes;
}

function createInitialBags(): Record<BagId, number> {
  return {
    bag_organic: 0,
    bag_paper_textile: 0,
    bag_plastic: 0,
    bag_metal_glass: 0,
    bag_hazmat: 0,
  };
}

function createInitialTools(): Record<ToolId, number> {
  return {
    rubber_gloves: 0,
    cutproof_gloves: 0,
    safety_boots: 0,
    sorting_hook: 0,
    hand_magnet: 0,
    handcart: 0,
    cargo_bike: 0,
    motor_cart: 0,
    pickup_truck: 0,
    mini_dump_truck: 0,
    respirator_mask: 0,
    hazmat_suit: 0,
    apd_full: 0,
  };
}

function createInitialMachines(): Record<MachineId, MachineState> {
  return {
    washer: {
      id: 'washer',
      level: 0,
      queue: [],
      pendingPayoutRp: 0,
      totalProcessedCount: 0,
    },
    composter: {
      id: 'composter',
      level: 0,
      mode: 'compost',
      queue: [],
      pendingPayoutRp: 0,
      totalProcessedCount: 0,
    },
    crusher: {
      id: 'crusher',
      level: 0,
      queue: [],
      pendingPayoutRp: 0,
      totalProcessedCount: 0,
    },
    thrift: {
      id: 'thrift',
      level: 0,
      queue: [],
      pendingPayoutRp: 0,
      totalProcessedCount: 0,
    },
    press_rdf: {
      id: 'press_rdf',
      level: 0,
      queue: [],
      pendingPayoutRp: 0,
      totalProcessedCount: 0,
    },
  };
}

export function createInitialState(
  configOrRng?: GameConfig | (() => number),
  maybeRng?: () => number,
): GameState {
  const config =
    typeof configOrRng === 'function' ? DEFAULT_GAME_CONFIG : (configOrRng ?? DEFAULT_GAME_CONFIG);
  const rng = typeof configOrRng === 'function' ? configOrRng : maybeRng;
  const tuning = config.worldTuning;
  const clock = createInitialClock(tuning);
  const initialTruckCountdownSec = computeSecUntilNextMorningTruck(
    clock.timeOfDayHours,
    clock.currentDayDurationSec,
  );

  return {
    saveVersion: SAVE_VERSION,
    rupiah: 0,
    totalEarnedRp: 0,
    totalClearedKg: 0,
    mountainRemainingKg: tuning.initialMountainKg,
    recentClearedSamples: [],
    elapsedSec: 0,
    environmentScore: 100,
    player: {
      x: -460,
      z: -20,
      facingYaw: 0,
      targetX: null,
      targetZ: null,
      stamina: 100,
      maxStamina: 100,
      fatiguePenalty: 0,
      injuryPenalty: 0,
      sinkTrap: null,
      sinkCooldownSec: 0,
      exhaustedTimerSec: 0,
      recoilTimerSec: 0,
      dirtyFeedbackTimerSec: 0,
    },
    bags: createInitialBags(),
    tools: createInitialTools(),
    inventory: {},
    machines: createInitialMachines(),
    worldTrash: spawnTrashBatch(Math.min(tuning.activePileTargetCount, 240), {
      initial: true,
      rng,
    }),
    truck: {
      countdownSec: initialTruckCountdownSec,
      intervalSec: clock.currentDayDurationSec,
      dumpTonPerArrival: tuning.truckDumpTons,
      arrivalCount: 0,
      activeAnimationSec: 0,
    },
    clock,
    claimedMilestonesKg: [],
    pickedKgByItem: {},
    facilityWorld: { stations: {}, stagingPiles: {} },
    actionBatch: [],
  };
}

function appendActionBatch(
  existing: readonly ActionBatchEntry[],
  entry: ActionBatchEntry,
): ActionBatchEntry[] {
  const next = [...existing, entry];
  if (next.length > MAX_ACTION_BATCH) {
    return next.slice(next.length - MAX_ACTION_BATCH);
  }
  return next;
}

function checkMilestones(
  totalClearedKg: number,
  claimedMilestonesKg: readonly number[],
): { nextClaimed: number[]; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let nextClaimed: number[] | null = null;

  for (const milestone of MILESTONES) {
    if (totalClearedKg >= milestone.kg && !claimedMilestonesKg.includes(milestone.kg)) {
      if (!nextClaimed) {
        nextClaimed = [...claimedMilestonesKg];
      }
      nextClaimed.push(milestone.kg);
      events.push({
        type: 'MILESTONE_REACHED',
        kg: milestone.kg,
        factId: milestone.factId,
      });
    }
  }

  return {
    nextClaimed: nextClaimed ?? [...claimedMilestonesKg],
    events,
  };
}

function applyTruckInflow(state: GameState, config: GameConfig): SimStepResult {
  const addedKg = state.truck.dumpTonPerArrival * 1000;
  const nextArrivalCount = state.truck.arrivalCount + 1;
  const freshNodes = spawnTrashBatch(TRUCK_SPAWN_COUNT, { edgeDump: true });
  const maxWorldTrash = Math.min(Math.max(280, config.worldTuning.activePileTargetCount + 70), 310);
  let nextWorldTrash = [...state.worldTrash, ...freshNodes];
  if (nextWorldTrash.length > maxWorldTrash) {
    nextWorldTrash = nextWorldTrash.slice(nextWorldTrash.length - maxWorldTrash);
  }

  const nextCountdownSec = state.clock
    ? computeSecUntilNextMorningTruck(
        state.clock.timeOfDayHours,
        state.clock.currentDayDurationSec,
      )
    : state.truck.intervalSec;

  const nextState: GameState = {
    ...state,
    mountainRemainingKg: state.mountainRemainingKg + addedKg,
    worldTrash: nextWorldTrash,
    truck: {
      ...state.truck,
      countdownSec: nextCountdownSec,
      arrivalCount: nextArrivalCount,
      activeAnimationSec: TRUCK_ANIMATION_SEC,
    },
  };

  return {
    state: nextState,
    events: [
      {
        type: 'TRUCK_ARRIVED',
        arrivalCount: nextArrivalCount,
        tonsAdded: state.truck.dumpTonPerArrival,
      },
    ],
  };
}

export type DispatchableSimAction =
  | SimAction
  | { type: 'PICK_TRASH'; uid: string; itemId?: string };

export function dispatchAction(
  state: GameState,
  action: DispatchableSimAction,
  config: GameConfig = DEFAULT_GAME_CONFIG,
): SimStepResult {
  const tuning = config.worldTuning;

  switch (action.type) {
    case 'PICK_TRASH': {
      const nodeIdx = state.worldTrash.findIndex((n) => n.uid === action.uid);
      const fromWorldTrash = nodeIdx !== -1;
      const resolvedItemId = fromWorldTrash
        ? state.worldTrash[nodeIdx].itemId
        : 'itemId' in action && typeof action.itemId === 'string'
          ? action.itemId
          : '';

      if (!resolvedItemId) {
        return {
          state,
          events: [{ type: 'PICKUP_REJECTED', reason: 'ITEM_NOT_FOUND', itemId: '' }],
        };
      }

      const item = WASTE_BY_ID[resolvedItemId];
      if (!item) {
        return {
          state,
          events: [{ type: 'PICKUP_REJECTED', reason: 'ITEM_NOT_FOUND', itemId: resolvedItemId }],
        };
      }

      const resolvedUid = fromWorldTrash ? state.worldTrash[nodeIdx].uid : action.uid;

      const evaluation = evaluatePickup(state, item);
      if (!evaluation.allowed) {
        const reason = evaluation.reason ?? 'BAG_LOCKED';
        const hasCutproof = (state.tools.cutproof_gloves ?? 0) >= 1;
        const hasFullApd = (state.tools.apd_full ?? 0) >= 1;
        const sharpRejectHurt =
          item.tags.includes('Sharp') &&
          !hasCutproof &&
          !hasFullApd &&
          (reason === 'BAG_LOCKED' || reason === 'BARE_HANDS_ONLY_PET');

        if (sharpRejectHurt) {
          const prevInjury = state.player.injuryPenalty ?? 0;
          const nextInjuryPenalty = clampValue(
            prevInjury + tuning.sharpLockedInjuryPenalty,
            0,
            tuning.maxInjuryPenalty,
          );
          const injuryCapAdded = nextInjuryPenalty - prevInjury;
          const nextPlayerPreview = {
            ...state.player,
            injuryPenalty: nextInjuryPenalty,
          };
          const effectiveMax = getEffectiveMaxStamina(
            { ...state, player: nextPlayerPreview },
            tuning,
          );
          const nextStamina = Math.min(
            effectiveMax,
            Math.max(0, state.player.stamina - SHARP_REJECT_STAMINA_HIT),
          );
          const nextExhaustedTimerSec =
            nextStamina <= 0
              ? Math.max(state.player.exhaustedTimerSec, EXHAUSTED_DURATION_SEC)
              : state.player.exhaustedTimerSec;
          const nextRecoilTimerSec = Math.max(state.player.recoilTimerSec, RECOIL_DURATION_SEC);

          return {
            state: {
              ...state,
              player: {
                ...nextPlayerPreview,
                stamina: nextStamina,
                exhaustedTimerSec: nextExhaustedTimerSec,
                recoilTimerSec: nextRecoilTimerSec,
              },
            },
            events: [
              {
                type: 'PICKUP_REJECTED',
                reason,
                itemId: item.id,
                ...(injuryCapAdded > 0 ? { injuryCapAdded } : {}),
              },
            ],
          };
        }

        return {
          state,
          events: [
            {
              type: 'PICKUP_REJECTED',
              reason,
              itemId: item.id,
            },
          ],
        };
      }

      const nextWorldTrash = fromWorldTrash
        ? [...state.worldTrash.slice(0, nodeIdx), ...state.worldTrash.slice(nodeIdx + 1)]
        : state.worldTrash;

      const prevEntry = state.inventory[item.id];
      const isCleanPickup = !item.tags.includes('Dirty');
      const nextEntry: InventoryEntry = {
        itemId: item.id,
        count: (prevEntry?.count ?? 0) + 1,
        washedCount: (prevEntry?.washedCount ?? 0) + (isCleanPickup ? 1 : 0),
      };

      const nextInventory: Record<string, InventoryEntry> = {
        ...state.inventory,
        [item.id]: nextEntry,
      };

      const hasFullApd = (state.tools.apd_full ?? 0) >= 1;
      const hasRubberGloves = (state.tools.rubber_gloves ?? 0) >= 1;
      const hasCutproof = (state.tools.cutproof_gloves ?? 0) >= 1;

      let fatigueGain = tuning.fatiguePerPickup;
      if (item.tags.includes('Dirty') && !hasRubberGloves && !hasFullApd) {
        fatigueGain *= 1.4;
      }
      if (hasFullApd) {
        fatigueGain *= 0.3;
      }
      const nextFatiguePenalty = clampValue(
        (state.player.fatiguePenalty ?? 0) + fatigueGain,
        0,
        tuning.fatigueMaxCapPenalty,
      );

      const sharpPickedHurt = item.tags.includes('Sharp') && !hasCutproof && !hasFullApd;
      const prevInjury = state.player.injuryPenalty ?? 0;
      const nextInjuryPenalty = sharpPickedHurt
        ? clampValue(prevInjury + tuning.sharpInjuryPenalty, 0, tuning.maxInjuryPenalty)
        : prevInjury;
      const injuryCapAdded = nextInjuryPenalty - prevInjury;

      const nextPlayerPreview = {
        ...state.player,
        fatiguePenalty: nextFatiguePenalty,
        injuryPenalty: nextInjuryPenalty,
      };
      const effectiveMax = getEffectiveMaxStamina({ ...state, player: nextPlayerPreview }, tuning);
      const nextStamina = Math.min(
        effectiveMax,
        Math.max(0, state.player.stamina - evaluation.staminaCost),
      );
      const nextExhaustedTimerSec =
        nextStamina <= 0
          ? Math.max(state.player.exhaustedTimerSec, EXHAUSTED_DURATION_SEC)
          : state.player.exhaustedTimerSec;
      const nextRecoilTimerSec = evaluation.triggersRecoil
        ? Math.max(state.player.recoilTimerSec, RECOIL_DURATION_SEC)
        : state.player.recoilTimerSec;
      const needsDirtyFeedback = item.tags.includes('Dirty') && !hasRubberGloves && !hasFullApd;
      const nextDirtyFeedbackTimerSec = needsDirtyFeedback
        ? DIRTY_FEEDBACK_DURATION_SEC
        : (state.player.dirtyFeedbackTimerSec ?? 0);

      const nextTotalClearedKg = state.totalClearedKg + item.unitWeightKg;
      const nextMountainRemainingKg = Math.max(0, state.mountainRemainingKg - item.unitWeightKg);
      const windowStart = state.elapsedSec - 60;
      const nextSamples = [
        ...state.recentClearedSamples.filter((s) => s.t >= windowStart),
        { t: state.elapsedSec, kg: item.unitWeightKg },
      ];
      const prevPickedKg = state.pickedKgByItem ?? {};
      const nextPickedKgByItem: Record<string, number> = {
        ...prevPickedKg,
        [item.id]: (prevPickedKg[item.id] ?? 0) + item.unitWeightKg,
      };

      const milestoneCheck = checkMilestones(nextTotalClearedKg, state.claimedMilestonesKg);

      const events: SimEvent[] = [
        {
          type: 'PICKED_TRASH',
          itemId: item.id,
          uid: resolvedUid,
          kg: item.unitWeightKg,
          ...(evaluation.staminaCost > 0 ? { staminaHit: evaluation.staminaCost } : {}),
          ...(injuryCapAdded > 0 ? { injuryCapAdded } : {}),
        },
        ...milestoneCheck.events,
      ];

      const nextState: GameState = {
        ...state,
        totalClearedKg: nextTotalClearedKg,
        mountainRemainingKg: nextMountainRemainingKg,
        recentClearedSamples: nextSamples,
        pickedKgByItem: nextPickedKgByItem,
        player: {
          ...nextPlayerPreview,
          stamina: nextStamina,
          exhaustedTimerSec: nextExhaustedTimerSec,
          recoilTimerSec: nextRecoilTimerSec,
          dirtyFeedbackTimerSec: nextDirtyFeedbackTimerSec,
        },
        inventory: nextInventory,
        worldTrash: nextWorldTrash,
        claimedMilestonesKg: milestoneCheck.nextClaimed,
        actionBatch: appendActionBatch(state.actionBatch, {
          ts: state.elapsedSec,
          type: action.type,
          deltaRp: 0,
          deltaKg: item.unitWeightKg,
        }),
      };

      return { state: nextState, events };
    }

    case 'SELL_AT_LOAK': {
      const sellEval = evaluateLapakSell(state, action.mode, action.group);
      if (sellEval.soldItems.length === 0) {
        if (sellEval.rejectedOrganicCount > 0) {
          return {
            state,
            events: [
              {
                type: 'SOLD_AT_LOAK',
                rp: 0,
                kg: 0,
                dirtyPenaltyApplied: false,
                rejectedOrganicCount: sellEval.rejectedOrganicCount,
              },
            ],
          };
        }
        return { state, events: [] };
      }

      const nextInventory: Record<string, InventoryEntry> = { ...state.inventory };
      for (const sold of sellEval.soldItems) {
        const prev = nextInventory[sold.itemId];
        if (!prev) continue;
        const remainingCount = prev.count - sold.count;
        if (remainingCount <= 0) {
          delete nextInventory[sold.itemId];
        } else {
          nextInventory[sold.itemId] = {
            ...prev,
            count: remainingCount,
            washedCount: Math.max(0, Math.min(prev.washedCount - sold.count, remainingCount)),
          };
        }
      }

      const nextState: GameState = {
        ...state,
        rupiah: state.rupiah + sellEval.totalRp,
        totalEarnedRp: state.totalEarnedRp + sellEval.totalRp,
        inventory: nextInventory,
        actionBatch: appendActionBatch(state.actionBatch, {
          ts: state.elapsedSec,
          type: action.type,
          deltaRp: sellEval.totalRp,
          deltaKg: 0,
        }),
      };

      return {
        state: nextState,
        events: [
          {
            type: 'SOLD_AT_LOAK',
            rp: sellEval.totalRp,
            kg: sellEval.totalKg,
            dirtyPenaltyApplied: sellEval.dirtyPenaltyApplied,
            rejectedOrganicCount: sellEval.rejectedOrganicCount,
          },
        ],
      };
    }

    case 'DEPOSIT_MACHINE': {
      const machine = state.machines[action.machineId];
      if (!machine || machine.level <= 0) {
        return { state, events: [] };
      }

      const hopperCap = getMachineHopperCapacity(action.machineId, machine.level);
      let freeSlots = hopperCap - machine.queue.length;
      if (freeSlots <= 0) {
        return { state, events: [] };
      }

      const candidateIds = action.itemId
        ? [action.itemId]
        : Object.keys(state.inventory);

      const nextInventory: Record<string, InventoryEntry> = { ...state.inventory };
      const addedQueueItems: MachineQueueItem[] = [];
      const speedMult = getMachineSpeedMultiplier(machine.level);
      const valueMult = getMachineValueMultiplier(machine.level);

      for (const itemId of candidateIds) {
        if (freeSlots <= 0) break;
        const entry = nextInventory[itemId];
        if (!entry || entry.count <= 0) continue;

        const item = WASTE_BY_ID[itemId];
        if (!item) continue;

        const recipe = evaluateMachineCompatibility(item, action.machineId, machine.mode);
        if (!recipe) continue;

        const takeCount = Math.min(entry.count, freeSlots);
        const durationSec = recipe.durationSec / speedMult;
        let remainingWashed = item.tags.includes('Dirty') ? entry.washedCount : entry.count;

        for (let i = 0; i < takeCount; i++) {
          const isWashed = remainingWashed > 0;
          if (isWashed) remainingWashed--;
          const synergyMult =
            isWashed && recipe.washedSynergyMultiplier ? recipe.washedSynergyMultiplier : 1;
          const payoutRp = Math.round(
            item.baseRawRpPerKg * item.unitWeightKg * recipe.rpMultiplier * valueMult * synergyMult,
          );

          addedQueueItems.push({
            itemId: item.id,
            washed: isWashed,
            remainingSec: durationSec,
            totalSec: durationSec,
            recipeOutputId: recipe.outputId,
            payoutRp,
            chainToMachineId: recipe.chainToMachineId,
          });
        }

        const remainingCount = entry.count - takeCount;
        if (remainingCount <= 0) {
          delete nextInventory[itemId];
        } else {
          nextInventory[itemId] = {
            ...entry,
            count: remainingCount,
            washedCount: Math.max(0, Math.min(remainingWashed, remainingCount)),
          };
        }

        freeSlots -= takeCount;
      }

      if (addedQueueItems.length === 0) {
        return { state, events: [] };
      }

      const nextMachine: MachineState = {
        ...machine,
        queue: [...machine.queue, ...addedQueueItems],
      };

      const nextState: GameState = {
        ...state,
        inventory: nextInventory,
        machines: {
          ...state.machines,
          [action.machineId]: nextMachine,
        },
        actionBatch: appendActionBatch(state.actionBatch, {
          ts: state.elapsedSec,
          type: action.type,
          deltaRp: 0,
          deltaKg: 0,
        }),
      };

      return {
        state: nextState,
        events: [
          {
            type: 'DEPOSITED_MACHINE',
            machineId: action.machineId,
            count: addedQueueItems.length,
          },
        ],
      };
    }

    case 'COLLECT_MACHINE': {
      const machine = state.machines[action.machineId];
      if (!machine || machine.pendingPayoutRp <= 0) {
        return { state, events: [] };
      }

      const payout = machine.pendingPayoutRp;
      const def = MACHINE_DEFS[action.machineId];

      const nextState: GameState = {
        ...state,
        rupiah: state.rupiah + payout,
        totalEarnedRp: state.totalEarnedRp + payout,
        machines: {
          ...state.machines,
          [action.machineId]: {
            ...machine,
            pendingPayoutRp: 0,
          },
        },
        actionBatch: appendActionBatch(state.actionBatch, {
          ts: state.elapsedSec,
          type: action.type,
          deltaRp: payout,
          deltaKg: 0,
        }),
      };

      return {
        state: nextState,
        events: [
          {
            type: 'MACHINE_PAYOUT',
            machineId: action.machineId,
            rp: payout,
            outputNameId: def.nameId,
            outputNameEn: def.nameEn,
          },
        ],
      };
    }

    case 'SET_COMPOSTER_MODE': {
      if (state.machines.composter.mode === action.mode) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          machines: {
            ...state.machines,
            composter: {
              ...state.machines.composter,
              mode: action.mode,
            },
          },
        },
        events: [],
      };
    }

    case 'BUY_BAG_UPGRADE': {
      const def = BAG_DEFS[action.bagId];
      if (!def || !def.enabledInPhase1) {
        return { state, events: [] };
      }
      const currentLevel = state.bags[action.bagId] ?? 0;
      if (currentLevel >= def.costsByLevelRp.length) {
        return { state, events: [] };
      }
      const cost = def.costsByLevelRp[currentLevel];
      if (state.rupiah < cost) {
        return { state, events: [] };
      }

      const nextLevel = currentLevel + 1;
      return {
        state: {
          ...state,
          rupiah: state.rupiah - cost,
          bags: {
            ...state.bags,
            [action.bagId]: nextLevel,
          },
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: -cost,
            deltaKg: 0,
          }),
        },
        events: [
          {
            type: 'UPGRADE_PURCHASED',
            kind: 'bag',
            id: action.bagId,
            level: nextLevel,
          },
        ],
      };
    }

    case 'BUY_TOOL_UPGRADE': {
      const def = TOOL_DEFS[action.toolId];
      if (!def) {
        return { state, events: [] };
      }
      if (def.requiresToolId && (state.tools[def.requiresToolId] ?? 0) < 1) {
        return { state, events: [] };
      }
      const currentLevel = state.tools[action.toolId] ?? 0;
      if (currentLevel >= def.maxLevel) {
        return { state, events: [] };
      }
      const cost = def.costsByLevelRp[currentLevel];
      if (state.rupiah < cost) {
        return { state, events: [] };
      }

      const nextLevel = currentLevel + 1;
      return {
        state: {
          ...state,
          rupiah: state.rupiah - cost,
          tools: {
            ...state.tools,
            [action.toolId]: nextLevel,
          },
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: -cost,
            deltaKg: 0,
          }),
        },
        events: [
          {
            type: 'UPGRADE_PURCHASED',
            kind: 'tool',
            id: action.toolId,
            level: nextLevel,
          },
        ],
      };
    }

    case 'BUY_MACHINE_UPGRADE': {
      const def = MACHINE_DEFS[action.machineId];
      const machine = state.machines[action.machineId];
      if (!def || !machine) {
        return { state, events: [] };
      }
      const currentLevel = machine.level;
      if (currentLevel >= def.maxLevel) {
        return { state, events: [] };
      }
      const cost = def.upgradeCostsRp[currentLevel];
      if (state.rupiah < cost) {
        return { state, events: [] };
      }

      const nextLevel = currentLevel + 1;
      return {
        state: {
          ...state,
          rupiah: state.rupiah - cost,
          machines: {
            ...state.machines,
            [action.machineId]: {
              ...machine,
              level: nextLevel,
            },
          },
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: -cost,
            deltaKg: 0,
          }),
        },
        events: [
          {
            type: 'UPGRADE_PURCHASED',
            kind: 'machine',
            id: action.machineId,
            level: nextLevel,
          },
        ],
      };
    }

    case 'BUY_HEALING': {
      const healingDef =
        config.healingItems.find((h) => h.id === action.healingId) ??
        HEALING_BY_ID[action.healingId];
      if (!healingDef || state.rupiah < healingDef.costRp) {
        return { state, events: [] };
      }

      const prevFatigue = state.player.fatiguePenalty ?? 0;
      const prevInjury = state.player.injuryPenalty ?? 0;
      const nextFatigue = Math.max(0, prevFatigue - healingDef.clearFatigue);
      const nextInjury = Math.max(0, prevInjury - healingDef.clearInjury);
      const clearedFatigue = prevFatigue - nextFatigue;
      const clearedInjury = prevInjury - nextInjury;

      const nextPlayerBase = {
        ...state.player,
        fatiguePenalty: nextFatigue,
        injuryPenalty: nextInjury,
      };
      const effectiveMax = getEffectiveMaxStamina({ ...state, player: nextPlayerBase }, tuning);
      const nextStamina = Math.min(effectiveMax, state.player.stamina + healingDef.restoreStamina);

      return {
        state: {
          ...state,
          rupiah: state.rupiah - healingDef.costRp,
          player: {
            ...nextPlayerBase,
            stamina: nextStamina,
          },
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: -healingDef.costRp,
            deltaKg: 0,
          }),
        },
        events: [
          {
            type: 'HEALED',
            healingId: healingDef.id,
            costRp: healingDef.costRp,
            clearedFatigue,
            clearedInjury,
          },
        ],
      };
    }

    case 'TRIGGER_SINK_TRAP': {
      if (state.player.sinkTrap?.active || (state.player.sinkCooldownSec ?? 0) > 0) {
        return { state, events: [] };
      }

      const pressesNeeded = Math.max(
        3,
        tuning.sinkBasePressesNeeded - (state.tools.safety_boots ?? 0),
      );
      const nextSinkTrap: SinkTrapState = {
        active: true,
        pressesDone: 0,
        pressesNeeded,
        elapsedSec: 0,
        hasSharpInCell: action.hasSharpInCell,
        accumulatedInjury: 0,
      };

      return {
        state: {
          ...state,
          player: {
            ...state.player,
            sinkTrap: nextSinkTrap,
          },
        },
        events: [
          {
            type: 'SINK_TRAPPED',
            hasSharpInCell: action.hasSharpInCell,
            pressesNeeded,
          },
        ],
      };
    }

    case 'STRUGGLE_SINK_TRAP': {
      const trap = state.player.sinkTrap;
      if (!trap || !trap.active) {
        return { state, events: [] };
      }

      const nextPressesDone = trap.pressesDone + 1;
      if (nextPressesDone >= trap.pressesNeeded) {
        return {
          state: {
            ...state,
            player: {
              ...state.player,
              sinkTrap: null,
              sinkCooldownSec: tuning.sinkCooldownSec,
            },
          },
          events: [
            {
              type: 'SINK_ESCAPED',
              totalInjuryAdded: trap.accumulatedInjury,
            },
          ],
        };
      }

      return {
        state: {
          ...state,
          player: {
            ...state.player,
            sinkTrap: {
              ...trap,
              pressesDone: nextPressesDone,
            },
          },
        },
        events: [],
      };
    }

    case 'TRIGGER_TRUCK_INFLOW': {
      const result = applyTruckInflow(state, config);
      return {
        state: {
          ...result.state,
          actionBatch: appendActionBatch(result.state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: 0,
            deltaKg: 0,
          }),
        },
        events: result.events,
      };
    }

    case 'SET_PLAYER_POS': {
      const dist = Math.hypot(action.x - state.player.x, action.z - state.player.z);
      const hasFullApd = (state.tools.apd_full ?? 0) >= 1;
      const enc = computeNguliEncumbrance(state.player.carriedCargo, state.tools);
      const moveFatigue =
        dist * tuning.fatiguePerMoveMeter * (hasFullApd ? 0.3 : 1) * enc.fatigueMultiplier;
      const nextFatiguePenalty = clampValue(
        (state.player.fatiguePenalty ?? 0) + moveFatigue,
        0,
        tuning.fatigueMaxCapPenalty,
      );
      const nextPlayerBase = {
        ...state.player,
        x: action.x,
        z: action.z,
        fatiguePenalty: nextFatiguePenalty,
      };
      const effectiveMax = getEffectiveMaxStamina({ ...state, player: nextPlayerBase }, tuning);
      return {
        state: {
          ...state,
          player: {
            ...nextPlayerBase,
            stamina: Math.min(nextPlayerBase.stamina, effectiveMax),
          },
        },
        events: [],
      };
    }

    case 'DEPOSIT_PORT': {
      const world = hydrateFacilityWorld(state.facilityWorld);
      const port = getPortById(world, action.portId);
      if (!port || port.direction === 'out') {
        return { state, events: [] };
      }
      const movedKg = addMassToPort(port, action.materialId, action.kg);
      if (movedKg <= 0) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          facilityWorld: serializeFacilityWorld(world),
        },
        events: [
          {
            type: 'PORT_DEPOSITED',
            portId: action.portId,
            materialId: action.materialId,
            kg: movedKg,
          },
        ],
      };
    }

    case 'PICKUP_PORT': {
      const world = hydrateFacilityWorld(state.facilityWorld);
      const port = getPortById(world, action.portId);
      if (!port) {
        return { state, events: [] };
      }
      const movedKg = removeMassFromPort(port, action.materialId, action.kg);
      if (movedKg <= 0) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          facilityWorld: serializeFacilityWorld(world),
        },
        events: [
          {
            type: 'PORT_PICKED_UP',
            portId: action.portId,
            materialId: action.materialId,
            kg: movedKg,
          },
        ],
      };
    }

    case 'RETRIEVE_PORT': {
      const world = hydrateFacilityWorld(state.facilityWorld);
      const port = getPortById(world, action.portId);
      if (!port) {
        return { state, events: [] };
      }
      const movedKg = removeMassFromPort(port, action.materialId, action.kg);
      if (movedKg <= 0) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          facilityWorld: serializeFacilityWorld(world),
        },
        events: [
          {
            type: 'PORT_PICKED_UP',
            portId: action.portId,
            materialId: action.materialId,
            kg: movedKg,
          },
        ],
      };
    }

    case 'DROP_CARGO': {
      if (!state.player.carriedCargo) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          player: { ...state.player, carriedCargo: null },
        },
        events: [],
      };
    }

    case 'USE_OJEK_FAST_TRAVEL': {
      const isFree =
        (state.tools.pickup_truck ?? 0) >= 1 || (state.tools.mini_dump_truck ?? 0) >= 1;
      const fee = isFree ? 0 : Math.max(0, Math.round(action.costRp));
      if (state.rupiah < fee) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          rupiah: state.rupiah - fee,
        },
        events: [],
      };
    }

    case 'SELL_AT_OFFTAKER': {
      const mat = MATERIAL_BY_ID[action.materialId];
      if (!mat || !Number.isFinite(action.kg) || action.kg <= 0) {
        return { state, events: [] };
      }
      const surgeMult =
        state.clock?.dailySurgeGroup === mat.group ? state.clock.dailySurgeMultiplier : 1;
      const rp = Math.round(action.kg * mat.marketRpPerKg * surgeMult);
      return {
        state: {
          ...state,
          rupiah: state.rupiah + rp,
          totalEarnedRp: state.totalEarnedRp + rp,
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: rp,
            deltaKg: action.kg,
          }),
        },
        events: [
          {
            type: 'OFFTAKER_SOLD',
            materialId: action.materialId,
            kg: action.kg,
            rp,
          },
        ],
      };
    }

    case 'SET_STATION_MODE': {
      const def = STATION_BY_ID[action.stationId];
      if (!def || !def.modes || !def.modes.includes(action.mode)) {
        return { state, events: [] };
      }
      const world = hydrateFacilityWorld(state.facilityWorld);
      world.machines[action.stationId].activeMode = action.mode;
      return {
        state: {
          ...state,
          facilityWorld: serializeFacilityWorld(world),
        },
        events: [],
      };
    }

    case 'BUY_STATION_UPGRADE': {
      const def = STATION_BY_ID[action.stationId];
      if (!def) return { state, events: [] };
      const world = hydrateFacilityWorld(state.facilityWorld);
      const machine = world.machines[action.stationId];
      if (machine.level >= def.maxLevel) return { state, events: [] };
      const cost = def.upgradeCostsRp[machine.level];
      if (typeof cost !== 'number' || state.rupiah < cost) return { state, events: [] };
      setMachineLevel(machine, machine.level + 1);
      return {
        state: {
          ...state,
          rupiah: state.rupiah - cost,
          facilityWorld: serializeFacilityWorld(world),
          actionBatch: appendActionBatch(state.actionBatch, {
            ts: state.elapsedSec,
            type: action.type,
            deltaRp: -cost,
            deltaKg: 0,
          }),
        },
        events: [
          {
            type: 'UPGRADE_PURCHASED',
            kind: 'machine',
            id: action.stationId,
            level: machine.level,
          },
        ],
      };
    }

    case 'RESET_SAVE': {
      return {
        state: createInitialState(config),
        events: [],
      };
    }
  }
}

export interface OfflineClockCatchupResult {
  state: GameState;
  missedTruckDumps: number;
  events: SimEvent[];
}

/**
 * Advances the persistent 24-hour world clock based on real wall-clock time elapsed
 * while the app was closed. Counts missed 06:00 morning truck deliveries (capped at 5),
 * rotates the Daily Market Surge, and syncs truck countdown to the next 06:00 delivery.
 */
export function applyOfflineClockCatchup(
  state: GameState,
  nowMs: number,
  config: GameConfig = DEFAULT_GAME_CONFIG,
): OfflineClockCatchupResult {
  const tuning = config.worldTuning;
  const currentDayDurationSec = computeCurrentDayDurationSec(state, tuning);
  const prevClock = state.clock ?? createInitialClock(tuning, nowMs);

  const elapsedRealSec = Math.max(0, (nowMs - prevClock.lastWallClockMs) / 1000);
  const deltaHours = (elapsedRealSec / currentDayDurationSec) * 24;
  const rawCrossings = countMorningCrossings(prevClock.timeOfDayHours, deltaHours);
  const nextTimeOfDayHours = normalizeHours(prevClock.timeOfDayHours + deltaHours);
  const nextDayNumber = prevClock.dayNumber + rawCrossings;
  const missedTruckDumps = Math.min(MAX_OFFLINE_TRUCK_CATCHUP, rawCrossings);

  const surge =
    rawCrossings > 0
      ? computeDailySurge(nextDayNumber)
      : { group: prevClock.dailySurgeGroup, multiplier: prevClock.dailySurgeMultiplier };

  const nextClock: WorldClockState = {
    dayNumber: nextDayNumber,
    timeOfDayHours: nextTimeOfDayHours,
    currentDayDurationSec,
    lastWallClockMs: nowMs,
    dailySurgeGroup: surge.group,
    dailySurgeMultiplier: surge.multiplier,
  };

  const nextCountdownSec = computeSecUntilNextMorningTruck(
    nextTimeOfDayHours,
    currentDayDurationSec,
  );

  let nextState: GameState = {
    ...state,
    clock: nextClock,
    truck: {
      ...state.truck,
      countdownSec: nextCountdownSec,
      intervalSec: currentDayDurationSec,
    },
  };

  const events: SimEvent[] = [];

  if (rawCrossings > 0) {
    events.push({
      type: 'NEW_DAY_SURGE',
      dayNumber: nextDayNumber,
      group: nextClock.dailySurgeGroup,
      multiplier: nextClock.dailySurgeMultiplier,
    });
  }

  for (let i = 0; i < missedTruckDumps; i++) {
    const truckRes = applyTruckInflow(nextState, config);
    nextState = truckRes.state;
    events.push(...truckRes.events);
  }

  return {
    state: nextState,
    missedTruckDumps,
    events,
  };
}

export interface StepSimulationOptions {
  /** Set true when App.tsx owns a live FacilityEcsWorld to prevent double-stepping stepMachines(). */
  skipFacilityStep?: boolean;
}

export function stepSimulation(
  state: GameState,
  dtSec: number,
  config: GameConfig = DEFAULT_GAME_CONFIG,
  options: StepSimulationOptions = {},
): SimStepResult {
  if (dtSec <= 0) {
    return { state, events: [] };
  }

  const tuning = config.worldTuning;
  const events: SimEvent[] = [];
  const nextElapsedSec = state.elapsedSec + dtSec;
  const windowStart = nextElapsedSec - 60;
  const nextSamples = state.recentClearedSamples.filter((s) => s.t >= windowStart);

  // Sink trap (Terjeblos) tick & cooldown decay
  let nextSinkTrap: SinkTrapState | null = state.player.sinkTrap ?? null;
  let nextSinkCooldownSec = state.player.sinkCooldownSec ?? 0;
  let nextInjuryPenalty = state.player.injuryPenalty ?? 0;

  if (nextSinkTrap?.active) {
    let addedInjury = 0;
    if ((state.tools.apd_full ?? 0) === 0) {
      const sharpMult = nextSinkTrap.hasSharpInCell ? tuning.sinkSharpMultiplier : 1;
      const bootsMitigation = Math.max(0.25, 1 - (state.tools.safety_boots ?? 0) * 0.35);
      const injuryRate = tuning.sinkInjuryPerSec * sharpMult * bootsMitigation;
      addedInjury = injuryRate * dtSec;
      nextInjuryPenalty = clampValue(nextInjuryPenalty + addedInjury, 0, tuning.maxInjuryPenalty);
    }
    nextSinkTrap = {
      ...nextSinkTrap,
      elapsedSec: nextSinkTrap.elapsedSec + dtSec,
      accumulatedInjury: nextSinkTrap.accumulatedInjury + addedInjury,
    };
  } else {
    nextSinkCooldownSec = Math.max(0, nextSinkCooldownSec - dtSec);
  }

  // Player stamina regen and timers (clamped to effectiveMaxStamina)
  const effectiveMax = getEffectiveMaxStamina(
    {
      ...state,
      player: {
        ...state.player,
        injuryPenalty: nextInjuryPenalty,
      },
    },
    tuning,
  );
  const regenRate =
    BASE_STAMINA_REGEN_PER_SEC * ((state.tools.apd_full ?? 0) >= 1 ? 2 : 1);
  const nextStamina = Math.min(effectiveMax, state.player.stamina + regenRate * dtSec);
  const nextExhaustedTimerSec = Math.max(0, state.player.exhaustedTimerSec - dtSec);
  const nextRecoilTimerSec = Math.max(0, state.player.recoilTimerSec - dtSec);
  const nextDirtyFeedbackTimerSec = Math.max(0, (state.player.dirtyFeedbackTimerSec ?? 0) - dtSec);

  // Tick unlocked machines (washer runs first in MACHINE_IDS so chained items enter downstream)
  const nextMachines: Record<MachineId, MachineState> = {
    washer: { ...state.machines.washer, queue: state.machines.washer.queue.map((q) => ({ ...q })) },
    composter: {
      ...state.machines.composter,
      queue: state.machines.composter.queue.map((q) => ({ ...q })),
    },
    crusher: {
      ...state.machines.crusher,
      queue: state.machines.crusher.queue.map((q) => ({ ...q })),
    },
    thrift: { ...state.machines.thrift, queue: state.machines.thrift.queue.map((q) => ({ ...q })) },
    press_rdf: {
      ...state.machines.press_rdf,
      queue: state.machines.press_rdf.queue.map((q) => ({ ...q })),
    },
  };

  let nextRupiah = state.rupiah;
  let nextTotalEarnedRp = state.totalEarnedRp;
  let nextEnvironmentScore = state.environmentScore;
  let nextFacilityWorld = state.facilityWorld;

  if (
    !options.skipFacilityStep &&
    state.facilityWorld &&
    Object.keys(state.facilityWorld.stations).length > 0
  ) {
    const world = hydrateFacilityWorld(state.facilityWorld);
    const stepRes = stepMachines(world, dtSec, {
      dailySurgeGroup: state.clock?.dailySurgeGroup,
      dailySurgeMultiplier: state.clock?.dailySurgeMultiplier,
    });
    if (stepRes.events.length > 0) events.push(...stepRes.events);
    nextRupiah += stepRes.deltaRupiah;
    nextTotalEarnedRp += stepRes.deltaRupiah;
    nextEnvironmentScore = clampValue(
      nextEnvironmentScore + stepRes.deltaEnvironmentScore,
      0,
      100,
    );
    nextFacilityWorld = serializeFacilityWorld(world);
  }

  for (const machineId of MACHINE_IDS) {
    const machine = nextMachines[machineId];
    if (machine.level <= 0 || machine.queue.length === 0) continue;

    let remainingDt = dtSec;
    while (remainingDt > 0 && machine.queue.length > 0) {
      const current = machine.queue[0];
      if (current.remainingSec > remainingDt) {
        current.remainingSec -= remainingDt;
        remainingDt = 0;
      } else {
        remainingDt -= current.remainingSec;
        machine.queue.shift();
        machine.totalProcessedCount += 1;

        let chained = false;
        if (current.chainToMachineId) {
          const targetId = current.chainToMachineId;
          const targetMachine = nextMachines[targetId];
          const targetCap = getMachineHopperCapacity(targetId, targetMachine.level);
          const itemDef = WASTE_BY_ID[current.itemId];
          const downstreamRecipe = itemDef
            ? evaluateMachineCompatibility(itemDef, targetId, targetMachine.mode)
            : null;

          if (
            targetMachine.level >= 1 &&
            targetMachine.queue.length < targetCap &&
            downstreamRecipe &&
            itemDef
          ) {
            const targetSpeed = getMachineSpeedMultiplier(targetMachine.level);
            const targetValue = getMachineValueMultiplier(targetMachine.level);
            const synergy = downstreamRecipe.washedSynergyMultiplier ?? 1;
            const durationSec = downstreamRecipe.durationSec / targetSpeed;
            const payoutRp = Math.round(
              itemDef.baseRawRpPerKg *
                itemDef.unitWeightKg *
                downstreamRecipe.rpMultiplier *
                targetValue *
                synergy,
            );

            targetMachine.queue.push({
              itemId: itemDef.id,
              washed: true,
              remainingSec: durationSec,
              totalSec: durationSec,
              recipeOutputId: downstreamRecipe.outputId,
              payoutRp,
              chainToMachineId: downstreamRecipe.chainToMachineId,
            });

            events.push({
              type: 'MACHINE_CHAINED',
              from: machineId,
              to: targetId,
              itemId: itemDef.id,
            });
            chained = true;
          }
        }

        if (!chained) {
          nextRupiah += current.payoutRp;
          nextTotalEarnedRp += current.payoutRp;

          const itemDef = WASTE_BY_ID[current.itemId];
          const matchedRecipe = itemDef?.recipes.find(
            (r) => r.outputId === current.recipeOutputId,
          );
          const machineDef = MACHINE_DEFS[machineId];

          events.push({
            type: 'MACHINE_PAYOUT',
            machineId,
            rp: current.payoutRp,
            outputNameId: matchedRecipe?.outputNameId ?? machineDef.nameId,
            outputNameEn: matchedRecipe?.outputNameEn ?? machineDef.nameEn,
          });
        }
      }
    }
  }

  // Advance persistent 24-hour day-night cycle & Daily Market Surge
  const currentDayDurationSec = computeCurrentDayDurationSec(state, tuning);
  const prevClock = state.clock ?? createInitialClock(tuning);
  const deltaHours = (dtSec / currentDayDurationSec) * 24;
  const morningCrossings = countMorningCrossings(prevClock.timeOfDayHours, deltaHours);
  const nextTimeOfDayHours = normalizeHours(prevClock.timeOfDayHours + deltaHours);
  const nextDayNumber = prevClock.dayNumber + morningCrossings;
  const nextSurge =
    morningCrossings > 0
      ? computeDailySurge(nextDayNumber)
      : { group: prevClock.dailySurgeGroup, multiplier: prevClock.dailySurgeMultiplier };

  const nextClock: WorldClockState = {
    dayNumber: nextDayNumber,
    timeOfDayHours: nextTimeOfDayHours,
    currentDayDurationSec,
    lastWallClockMs: Date.now(),
    dailySurgeGroup: nextSurge.group,
    dailySurgeMultiplier: nextSurge.multiplier,
  };

  const nextTruckCountdownSec = computeSecUntilNextMorningTruck(
    nextTimeOfDayHours,
    currentDayDurationSec,
  );

  let nextState: GameState = {
    ...state,
    elapsedSec: nextElapsedSec,
    rupiah: nextRupiah,
    totalEarnedRp: nextTotalEarnedRp,
    environmentScore: nextEnvironmentScore,
    facilityWorld: nextFacilityWorld,
    recentClearedSamples: nextSamples,
    player: {
      ...state.player,
      stamina: nextStamina,
      injuryPenalty: nextInjuryPenalty,
      sinkTrap: nextSinkTrap,
      sinkCooldownSec: nextSinkCooldownSec,
      exhaustedTimerSec: nextExhaustedTimerSec,
      recoilTimerSec: nextRecoilTimerSec,
      dirtyFeedbackTimerSec: nextDirtyFeedbackTimerSec,
    },
    machines: nextMachines,
    clock: nextClock,
    truck: {
      ...state.truck,
      countdownSec: nextTruckCountdownSec,
      intervalSec: currentDayDurationSec,
      activeAnimationSec: Math.max(0, state.truck.activeAnimationSec - dtSec),
    },
  };

  // Morning 06:00 delivery triggers NEW_DAY_SURGE + routine 7-ton Truck Arrival
  if (morningCrossings > 0) {
    events.push({
      type: 'NEW_DAY_SURGE',
      dayNumber: nextDayNumber,
      group: nextClock.dailySurgeGroup,
      multiplier: nextClock.dailySurgeMultiplier,
    });
    const truckRes = applyTruckInflow(nextState, config);
    nextState = truckRes.state;
    events.push(...truckRes.events);
  }

  return { state: nextState, events };
}

export function getNetRateStats(state: GameState): NetRateStats {
  const windowStart = state.elapsedSec - 60;
  let playerKgPerMin = 0;
  for (const sample of state.recentClearedSamples) {
    if (sample.t >= windowStart) {
      playerKgPerMin += sample.kg;
    }
  }

  const inflowKgPerMin =
    ((state.truck.dumpTonPerArrival * 1000) / state.truck.intervalSec) * 60;
  const netKgPerMin = playerKgPerMin - inflowKgPerMin;

  return {
    playerKgPerMin,
    inflowKgPerMin,
    netKgPerMin,
  };
}
