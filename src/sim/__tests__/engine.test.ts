import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_CONFIG, DEFAULT_WORLD_TUNING } from '../config/gameConfig';
import { getMachineHopperCapacity } from '../config/machines';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import {
  applyOfflineClockCatchup,
  createInitialState,
  dispatchAction,
  getNetRateStats,
  stepSimulation,
} from '../engine';
import { calculateOfflineProgress } from '../offline';
import {
  computeCurrentDayDurationSec,
  getEffectiveMaxStamina,
  getPlayerMoveSpeed,
} from '../tagEngine';
import type { GameState } from '../types';

function withTrashNode(state: GameState, uid: string, itemId: string): GameState {
  return {
    ...state,
    worldTrash: [
      { uid, itemId, x: 0, z: -3, rotY: 0, scale: 1 },
      ...state.worldTrash,
    ],
  };
}

describe('engine', () => {
  it('initializes clean starter state with configured stacked trash nodes in active pile bounds', () => {
    const state = createInitialState(() => 0.5);
    expect(state.rupiah).toBe(0);
    expect(state.mountainRemainingKg).toBe(DEFAULT_WORLD_TUNING.initialMountainKg);
    expect(state.player.x).toBe(-460);
    expect(state.player.z).toBe(-20);
    expect(state.player.facingYaw).toBe(0);
    expect(state.player.fatiguePenalty).toBe(0);
    expect(state.player.injuryPenalty).toBe(0);
    expect(state.player.sinkTrap).toBeNull();
    expect(state.player.sinkCooldownSec).toBe(0);
    expect(state.player.dirtyFeedbackTimerSec).toBe(0);
    expect(state.pickedKgByItem).toEqual({});
    expect(state.clock).toMatchObject({
      dayNumber: 1,
      timeOfDayHours: 8.5,
      currentDayDurationSec: 86400,
      dailySurgeGroup: 'C',
      dailySurgeMultiplier: 1.55,
    });
    // Synced to remaining real seconds until next 06:00 morning truck: (21.5 / 24) * 86400 = 77400s (21:30:00)
    expect(state.truck.countdownSec).toBeCloseTo(77400, 5);
    expect(state.truck.dumpTonPerArrival).toBe(DEFAULT_WORLD_TUNING.truckDumpTons);
    expect(state.worldTrash).toHaveLength(Math.min(DEFAULT_WORLD_TUNING.activePileTargetCount, 240));
    expect(state.machines.composter.mode).toBe('compost');

    // Every initial node lies inside the active pile zone with stacked initial y
    for (const node of state.worldTrash) {
      expect(node.x).toBeGreaterThanOrEqual(-12.5);
      expect(node.x).toBeLessThanOrEqual(8.0);
      expect(node.z).toBeGreaterThanOrEqual(-10.5);
      expect(node.z).toBeLessThanOrEqual(-1.6);
      expect(node.y).toBeDefined();
      expect(node.y!).toBeGreaterThanOrEqual(0.35);
      expect(node.y!).toBeLessThanOrEqual(2.8);
    }

    // First 25 front-heap nodes mix 20% clear PET directly among locked waste
    const frontPets = state.worldTrash
      .slice(0, 25)
      .filter((n) => n.itemId === 'plastic_pet_clear');
    expect(frontPets).toHaveLength(5);
  });

  it('Review Focus 1: SELL_AT_LOAK clean_only preserves Dirty items in inventory', () => {
    let state = createInitialState();
    state = {
      ...state,
      bags: { ...state.bags, bag_plastic: 2 },
      inventory: {
        plastic_pet_clear: { itemId: 'plastic_pet_clear', count: 2, washedCount: 2 },
        plastic_pet_dirty: { itemId: 'plastic_pet_dirty', count: 2, washedCount: 0 },
      },
    };

    const res = dispatchAction(state, { type: 'SELL_AT_LOAK', mode: 'clean_only' });
    // Day 1 has Group C Daily Market Surge (1.55x): round(2 * 0.15kg * 5200 * 1.55) = 2418 Rp
    expect(res.state.rupiah).toBe(2418);
    expect(res.state.inventory.plastic_pet_clear).toBeUndefined();
    expect(res.state.inventory.plastic_pet_dirty?.count).toBe(2);
    expect(res.events).toContainEqual(
      expect.objectContaining({
        type: 'SOLD_AT_LOAK',
        rp: 2418,
        dirtyPenaltyApplied: false,
      }),
    );
  });

  it('Review Focus 2: bare-hands & separate-bag rejections never mutate inventory', () => {
    let state = createInitialState();
    state = withTrashNode(state, 'pet_1', 'plastic_pet_clear');
    state = withTrashNode(state, 'pet_2', 'plastic_pet_clear');
    state = withTrashNode(state, 'card_1', 'paper_cardboard');
    state = withTrashNode(state, 'veg_1', 'organic_veg');

    // Pick 1st PET bottle
    const r1 = dispatchAction(state, { type: 'PICK_TRASH', uid: 'pet_1' });
    expect(r1.state.inventory.plastic_pet_clear?.count).toBe(1);
    expect(r1.events[0]).toMatchObject({ type: 'PICKED_TRASH', itemId: 'plastic_pet_clear' });

    // Reject 2nd PET bottle (BAG_FULL) without mutating
    const r2 = dispatchAction(r1.state, { type: 'PICK_TRASH', uid: 'pet_2' });
    expect(r2.state).toBe(r1.state);
    expect(r2.events).toEqual([
      { type: 'PICKUP_REJECTED', reason: 'BAG_FULL', itemId: 'plastic_pet_clear' },
    ]);

    // Reject cardboard (BAG_LOCKED)
    const r3 = dispatchAction(r1.state, { type: 'PICK_TRASH', uid: 'card_1' });
    expect(r3.state).toBe(r1.state);
    expect(r3.events).toEqual([
      { type: 'PICKUP_REJECTED', reason: 'BAG_LOCKED', itemId: 'paper_cardboard' },
    ]);

    // Reject veg (BAG_LOCKED)
    const r4 = dispatchAction(r1.state, { type: 'PICK_TRASH', uid: 'veg_1' });
    expect(r4.state).toBe(r1.state);
    expect(r4.events).toEqual([
      { type: 'PICKUP_REJECTED', reason: 'BAG_LOCKED', itemId: 'organic_veg' },
    ]);
  });

  it('Review Focus 3: Sharp injury triggers recoil & 0-stamina exhaustion auto-recovers', () => {
    let state = createInitialState();
    state = {
      ...state,
      bags: { ...state.bags, bag_metal_glass: 2 },
      player: { ...state.player, stamina: 25 },
    };
    state = withTrashNode(state, 'iron_1', 'metal_iron');
    state = withTrashNode(state, 'shards_1', 'glass_shards');

    // Picking iron with 25 stamina hits 0 -> triggers recoil + 2s exhaustion
    const hit = dispatchAction(state, { type: 'PICK_TRASH', uid: 'iron_1' });
    expect(hit.state.player.stamina).toBe(0);
    expect(hit.state.player.recoilTimerSec).toBeGreaterThan(0);
    expect(hit.state.player.exhaustedTimerSec).toBeCloseTo(2.0, 5);
    expect(hit.events[0]).toMatchObject({ type: 'PICKED_TRASH', staminaHit: 28 });

    // Exhausted slows movement to 0.35x and blocks pickup
    expect(getPlayerMoveSpeed(hit.state)).toBeCloseTo(8.2 * 0.35, 5);
    const blocked = dispatchAction(hit.state, { type: 'PICK_TRASH', uid: 'shards_1' });
    expect(blocked.events[0]).toMatchObject({ type: 'PICKUP_REJECTED', reason: 'EXHAUSTED' });

    // Stepping simulation 2.1s recovers exhaustion & regenerates stamina (no soft-lock)
    const recovered = stepSimulation(hit.state, 2.1);
    expect(recovered.state.player.exhaustedTimerSec).toBe(0);
    expect(recovered.state.player.stamina).toBeGreaterThan(20);
    expect(getPlayerMoveSpeed(recovered.state)).toBeCloseTo(8.2, 5);

    const canPickAgain = dispatchAction(recovered.state, { type: 'PICK_TRASH', uid: 'shards_1' });
    expect(canPickAgain.events[0]).toMatchObject({ type: 'PICKED_TRASH', itemId: 'glass_shards' });
  });

  it('triggers minor recoil, -14 stamina hit, and +12 injury cap when pressing PICK_TRASH on Sharp item with locked bag', () => {
    let state = createInitialState();
    // bag_metal_glass is Lv.0 (locked) and cutproof_gloves is Lv.0
    state = withTrashNode(state, 'locked_iron', 'metal_iron');

    const res = dispatchAction(state, { type: 'PICK_TRASH', uid: 'locked_iron' });
    expect(res.events).toEqual([
      {
        type: 'PICKUP_REJECTED',
        reason: 'BAG_LOCKED',
        itemId: 'metal_iron',
        injuryCapAdded: DEFAULT_WORLD_TUNING.sharpLockedInjuryPenalty,
      },
    ]);
    expect(res.state.inventory.metal_iron).toBeUndefined();
    expect(res.state.worldTrash.some((n) => n.uid === 'locked_iron')).toBe(true);
    expect(res.state.player.injuryPenalty).toBe(12);
    expect(res.state.player.stamina).toBe(86);
    expect(res.state.player.recoilTimerSec).toBeGreaterThan(0);

    // Even after long stamina regen, stamina cannot exceed effectiveMaxStamina (88)
    const regened = stepSimulation(res.state, 10);
    expect(getEffectiveMaxStamina(regened.state)).toBe(88);
    expect(regened.state.player.stamina).toBe(88);
  });

  it('sets dirtyFeedbackTimerSec > 0 on Dirty pickup without rubber gloves and decays in stepSimulation', () => {
    let state = createInitialState();
    state = {
      ...state,
      bags: { ...state.bags, bag_plastic: 1 },
    };
    state = withTrashNode(state, 'dirty_pet_1', 'plastic_pet_dirty');

    const picked = dispatchAction(state, { type: 'PICK_TRASH', uid: 'dirty_pet_1' });
    expect(picked.state.player.dirtyFeedbackTimerSec).toBeCloseTo(2.5, 5);

    const mid = stepSimulation(picked.state, 1.0);
    expect(mid.state.player.dirtyFeedbackTimerSec).toBeCloseTo(1.5, 5);

    const done = stepSimulation(mid.state, 2.0);
    expect(done.state.player.dirtyFeedbackTimerSec).toBe(0);

    // With rubber_gloves, dirtyFeedbackTimerSec is not triggered
    let gloved = createInitialState();
    gloved = {
      ...gloved,
      bags: { ...gloved.bags, bag_plastic: 1 },
      tools: { ...gloved.tools, rubber_gloves: 1 },
    };
    gloved = withTrashNode(gloved, 'dirty_pet_2', 'plastic_pet_dirty');
    const glovedPick = dispatchAction(gloved, { type: 'PICK_TRASH', uid: 'dirty_pet_2' });
    expect(glovedPick.state.player.dirtyFeedbackTimerSec).toBe(0);
  });

  describe('Review Focus 4: Washer auto-chain vs fallback auto-sell', () => {
    it('auto-sells at clean rate when downstream machine is locked', () => {
      const state = createInitialState();
      state.machines.washer.level = 1;
      state.machines.press_rdf.level = 0; // locked
      state.inventory.plastic_pet_dirty = {
        itemId: 'plastic_pet_dirty',
        count: 1,
        washedCount: 0,
      };

      const dep = dispatchAction(state, { type: 'DEPOSIT_MACHINE', machineId: 'washer' });
      expect(dep.events).toContainEqual({
        type: 'DEPOSITED_MACHINE',
        machineId: 'washer',
        count: 1,
      });

      // Washer cycle for dirty PET is 4s at Lv.1
      const stepped = stepSimulation(dep.state, 4.1);
      expect(stepped.state.machines.washer.queue).toHaveLength(0);
      expect(stepped.state.machines.press_rdf.queue).toHaveLength(0);
      // 4400 * 0.25 * 1.5 = 1650 Rp
      expect(stepped.state.rupiah).toBe(1650);
      expect(stepped.events).toContainEqual(
        expect.objectContaining({
          type: 'MACHINE_PAYOUT',
          machineId: 'washer',
          rp: 1650,
        }),
      );
    });

    it('auto-forwards into unlocked downstream machine with washed synergy multiplier', () => {
      const state = createInitialState();
      state.machines.washer.level = 1;
      state.machines.press_rdf.level = 1;
      state.machines.thrift.level = 1;
      state.inventory = {
        plastic_pet_dirty: { itemId: 'plastic_pet_dirty', count: 1, washedCount: 0 },
        textile_clothes: { itemId: 'textile_clothes', count: 1, washedCount: 0 },
      };

      const dep = dispatchAction(state, { type: 'DEPOSIT_MACHINE', machineId: 'washer' });
      expect(dep.state.machines.washer.queue).toHaveLength(2);

      // Finish 1st item (plastic_pet_dirty, 4s) -> chains to press_rdf
      const step1 = stepSimulation(dep.state, 4.0);
      expect(step1.events).toContainEqual({
        type: 'MACHINE_CHAINED',
        from: 'washer',
        to: 'press_rdf',
        itemId: 'plastic_pet_dirty',
      });
      expect(step1.state.machines.press_rdf.queue).toHaveLength(1);
      expect(step1.state.machines.press_rdf.queue[0].washed).toBe(true);
      // Expected washed synergy payout: round(4400 * 0.25 * 3.0 * 1.0 * 1.45) = 4785 Rp
      expect(step1.state.machines.press_rdf.queue[0].payoutRp).toBe(4785);
      expect(step1.state.rupiah).toBe(0);

      // Finish 2nd item (textile_clothes, 4s -> chains to thrift) + press_rdf (5s)
      const step2 = stepSimulation(step1.state, 10.0);
      expect(step2.events).toContainEqual({
        type: 'MACHINE_CHAINED',
        from: 'washer',
        to: 'thrift',
        itemId: 'textile_clothes',
      });
      // Finish thrift too
      const step3 = stepSimulation(step2.state, 10.0);
      // Clothes synergy payout: round(3500 * 2.5 * 3.4 * 1.0 * 1.5) = 44625 Rp
      expect(step3.state.rupiah).toBe(4785 + 44625);
    });

    it('gracefully falls back to auto-sell when downstream hopper is full', () => {
      const state = createInitialState();
      state.machines.washer.level = 1;
      state.machines.press_rdf.level = 1;

      const cap = getMachineHopperCapacity('press_rdf', 1);
      state.machines.press_rdf.queue = Array.from({ length: cap }, () => ({
        itemId: 'plastic_pet_clear',
        washed: true,
        remainingSec: 20,
        totalSec: 20,
        recipeOutputId: 'pure_pet_pellets',
        payoutRp: 4200,
      }));

      state.inventory.plastic_sachet = {
        itemId: 'plastic_sachet',
        count: 1,
        washedCount: 0,
      };

      const dep = dispatchAction(state, { type: 'DEPOSIT_MACHINE', machineId: 'washer' });
      const stepped = stepSimulation(dep.state, 4.1);

      expect(stepped.state.machines.press_rdf.queue).toHaveLength(cap);
      expect(stepped.events.some((e) => e.type === 'MACHINE_CHAINED')).toBe(false);
      // Fallback auto-sell: round(2200 * 0.1 * 1.4) = 308 Rp
      expect(stepped.state.rupiah).toBe(308);
      expect(stepped.events).toContainEqual(
        expect.objectContaining({
          type: 'MACHINE_PAYOUT',
          machineId: 'washer',
          rp: 308,
        }),
      );
    });
  });

  it('supports Tier 1 -> Tier 2 upgrades, prerequisites, milestones, and truck inflow', () => {
    const state = createInitialState();
    state.rupiah = 1_000_000;

    // Prerequisite check: cutproof_gloves requires rubber_gloves
    const blockedTool = dispatchAction(state, {
      type: 'BUY_TOOL_UPGRADE',
      toolId: 'cutproof_gloves',
    });
    expect(blockedTool.state.tools.cutproof_gloves).toBe(0);

    // Buy rubber_gloves then cutproof_gloves
    const r1 = dispatchAction(state, { type: 'BUY_TOOL_UPGRADE', toolId: 'rubber_gloves' });
    const r2 = dispatchAction(r1.state, { type: 'BUY_TOOL_UPGRADE', toolId: 'cutproof_gloves' });
    expect(r2.state.tools.rubber_gloves).toBe(1);
    expect(r2.state.tools.cutproof_gloves).toBe(1);

    // Buy bag_plastic and composter, switch composter mode to maggot
    const r3 = dispatchAction(r2.state, { type: 'BUY_BAG_UPGRADE', bagId: 'bag_plastic' });
    const r4 = dispatchAction(r3.state, { type: 'BUY_MACHINE_UPGRADE', machineId: 'composter' });
    const r5 = dispatchAction(r4.state, { type: 'SET_COMPOSTER_MODE', mode: 'maggot' });
    expect(r5.state.bags.bag_plastic).toBe(1);
    expect(r5.state.machines.composter.level).toBe(1);
    expect(r5.state.machines.composter.mode).toBe('maggot');

    // Trigger routine morning 06:00 truck inflow + NEW_DAY_SURGE by advancing past next 06:00
    const beforeMountain = r5.state.mountainRemainingKg;
    const currentDayDur = computeCurrentDayDurationSec(r5.state);
    const secUntilMorning = ((24 - r5.state.clock!.timeOfDayHours + 6) / 24) * currentDayDur;
    const afterTruck = stepSimulation(r5.state, secUntilMorning + 0.5);
    expect(afterTruck.state.truck.arrivalCount).toBe(1);
    expect(afterTruck.state.truck.activeAnimationSec).toBe(10);
    expect(afterTruck.state.mountainRemainingKg).toBe(beforeMountain + 7_000);
    expect(afterTruck.state.clock?.dayNumber).toBe(2);
    expect(afterTruck.events).toContainEqual({
      type: 'TRUCK_ARRIVED',
      arrivalCount: 1,
      tonsAdded: 7,
    });
    expect(afterTruck.events).toContainEqual(
      expect.objectContaining({
        type: 'NEW_DAY_SURGE',
        dayNumber: 2,
        group: afterTruck.state.clock?.dailySurgeGroup,
        multiplier: afterTruck.state.clock?.dailySurgeMultiplier,
      }),
    );

    // Net rate stats stay intentionally net-negative
    const stats = getNetRateStats(afterTruck.state);
    expect(stats.inflowKgPerMin).toBeCloseTo((7000 / afterTruck.state.truck.intervalSec) * 60, 2);
    expect(stats.netKgPerMin).toBeLessThan(0);

    // Milestone check at 50 kg
    let milestoneState: GameState = {
      ...afterTruck.state,
      totalClearedKg: 49.5,
      bags: { ...afterTruck.state.bags, bag_metal_glass: 1 },
    };
    milestoneState = withTrashNode(milestoneState, 'heavy_iron', 'metal_iron');
    const picked = dispatchAction(milestoneState, { type: 'PICK_TRASH', uid: 'heavy_iron' });
    expect(picked.state.totalClearedKg).toBeCloseTo(49.5 + WASTE_BY_ID.metal_iron.unitWeightKg, 5);
    expect(picked.state.claimedMilestonesKg).toContain(50);
    expect(picked.events).toContainEqual(
      expect.objectContaining({
        type: 'MILESTONE_REACHED',
        kg: 50,
      }),
    );

    // Offline progress stub caps at 4 hours
    const offline = calculateOfflineProgress(picked.state, 10 * 3600);
    expect(offline).toEqual({ earnedRp: 0, clearedKg: 0, cappedSec: 4 * 3600 });
  });

  it('keeps pile depletable (no auto-replenish outside truck inflow) and spawns 28 elevated nodes on truck arrival', () => {
    const state = createInitialState();
    const depleted: GameState = {
      ...state,
      worldTrash: state.worldTrash.slice(0, 10),
    };
    // Stepping without truck arrival does NOT replenish trash
    const stepped = stepSimulation(depleted, 5.0);
    expect(stepped.state.worldTrash).toHaveLength(10);

    // Truck arrival spawns 28 fresh nodes at y ∈ [2.2, 3.6]
    const afterTruck = dispatchAction(stepped.state, { type: 'TRIGGER_TRUCK_INFLOW' });
    expect(afterTruck.state.worldTrash).toHaveLength(38);
    const freshNodes = afterTruck.state.worldTrash.slice(10);
    for (const node of freshNodes) {
      expect(node.y).toBeDefined();
      expect(node.y!).toBeGreaterThanOrEqual(2.2);
      expect(node.y!).toBeLessThanOrEqual(3.6);
      expect(node.x).toBeGreaterThanOrEqual(-12.5);
      expect(node.x).toBeLessThanOrEqual(2.5);
    }
  });

  it('tracks pickedKgByItem, accumulates fatigue on PICK_TRASH & SET_PLAYER_POS, and caps stamina regen', () => {
    let state = createInitialState();
    state = {
      ...state,
      bags: { ...state.bags, bag_plastic: 2, bag_metal_glass: 2 },
    };
    state = withTrashNode(state, 'pet_c1', 'plastic_pet_clear');
    state = withTrashNode(state, 'pet_d1', 'plastic_pet_dirty');
    state = withTrashNode(state, 'iron_s1', 'metal_iron');

    // Clean pickup: base fatiguePerPickup (1.6) + pickedKgByItem tracked
    const r1 = dispatchAction(state, { type: 'PICK_TRASH', uid: 'pet_c1' });
    expect(r1.state.player.fatiguePenalty).toBeCloseTo(1.6, 5);
    expect(r1.state.pickedKgByItem?.plastic_pet_clear).toBeCloseTo(
      WASTE_BY_ID.plastic_pet_clear.unitWeightKg,
      5,
    );

    // Dirty pickup without rubber_gloves: +40% fatigue (1.6 * 1.4 = 2.24)
    const r2 = dispatchAction(r1.state, { type: 'PICK_TRASH', uid: 'pet_d1' });
    expect(r2.state.player.fatiguePenalty).toBeCloseTo(1.6 + 1.6 * 1.4, 5);

    // Sharp pickup without cutproof_gloves: adds sharpInjuryPenalty (18) and emits injuryCapAdded
    const r3 = dispatchAction(r2.state, { type: 'PICK_TRASH', uid: 'iron_s1' });
    expect(r3.state.player.injuryPenalty).toBe(18);
    expect(r3.events[0]).toMatchObject({
      type: 'PICKED_TRASH',
      itemId: 'metal_iron',
      injuryCapAdded: 18,
    });

    // Moving 10m adds 10 * fatiguePerMoveMeter (1.4)
    const moved = dispatchAction(r3.state, {
      type: 'SET_PLAYER_POS',
      x: r3.state.player.x + 10,
      z: r3.state.player.z,
    });
    const expectedFatigue = 1.6 + 1.6 * 1.4 + 1.6 + 10 * DEFAULT_WORLD_TUNING.fatiguePerMoveMeter;
    expect(moved.state.player.fatiguePenalty).toBeCloseTo(expectedFatigue, 5);

    // Stamina regen NEVER exceeds effectiveMaxStamina
    const expectedCap = getEffectiveMaxStamina(moved.state);
    expect(expectedCap).toBeCloseTo(100 - expectedFatigue - 18, 5);
    const regened = stepSimulation(moved.state, 20);
    expect(regened.state.player.stamina).toBeCloseTo(expectedCap, 5);

    // With apd_full >= 1, pickup and movement fatigue are reduced by 70%
    let apdState: GameState = {
      ...createInitialState(),
      bags: { ...createInitialState().bags, bag_plastic: 2 },
      tools: { ...createInitialState().tools, apd_full: 1 },
    };
    apdState = withTrashNode(apdState, 'dirty_apd', 'plastic_pet_dirty');
    const apdPick = dispatchAction(apdState, { type: 'PICK_TRASH', uid: 'dirty_apd' });
    expect(apdPick.state.player.fatiguePenalty).toBeCloseTo(1.6 * 0.3, 5);
  });

  it('supports BUY_HEALING for Fatigue (heal_es_teh / heal_kopi_jamu) and Injury (heal_plester / heal_p3k_full)', () => {
    let state = createInitialState(DEFAULT_GAME_CONFIG);
    state = {
      ...state,
      rupiah: 10_000,
      player: {
        ...state.player,
        stamina: 20,
        fatiguePenalty: 45,
        injuryPenalty: 40,
      },
    };

    // Es Teh clears 30 fatigue and restores 40 stamina (clamped to new effectiveMax = 100 - 15 - 40 = 45)
    const r1 = dispatchAction(state, { type: 'BUY_HEALING', healingId: 'heal_es_teh' });
    expect(r1.state.rupiah).toBe(10_000 - 600);
    expect(r1.state.player.fatiguePenalty).toBe(15);
    expect(r1.state.player.injuryPenalty).toBe(40);
    expect(r1.state.player.stamina).toBe(45);
    expect(r1.events).toEqual([
      {
        type: 'HEALED',
        healingId: 'heal_es_teh',
        costRp: 600,
        clearedFatigue: 30,
        clearedInjury: 0,
      },
    ]);

    // Plester clears 25 injury -> injury becomes 15, new effectiveMax = 70
    const r2 = dispatchAction(r1.state, { type: 'BUY_HEALING', healingId: 'heal_plester' });
    expect(r2.state.rupiah).toBe(10_000 - 600 - 1200);
    expect(r2.state.player.injuryPenalty).toBe(15);
    expect(r2.state.player.stamina).toBe(65);
    expect(r2.events[0]).toEqual({
      type: 'HEALED',
      healingId: 'heal_plester',
      costRp: 1200,
      clearedFatigue: 0,
      clearedInjury: 25,
    });

    // Kopi Jamu clears remaining 15 fatigue completely
    const r3 = dispatchAction(r2.state, { type: 'BUY_HEALING', healingId: 'heal_kopi_jamu' });
    expect(r3.state.player.fatiguePenalty).toBe(0);
    expect(r3.state.player.injuryPenalty).toBe(15);
    expect(r3.state.player.stamina).toBe(85);
    expect(r3.events[0]).toMatchObject({
      type: 'HEALED',
      healingId: 'heal_kopi_jamu',
      clearedFatigue: 15,
      clearedInjury: 0,
    });

    // Full P3K clears both injury and fatigue back to 100
    const injuredAgain: GameState = {
      ...r3.state,
      player: { ...r3.state.player, fatiguePenalty: 50, injuryPenalty: 50, stamina: 10 },
    };
    const r4 = dispatchAction(injuredAgain, { type: 'BUY_HEALING', healingId: 'heal_p3k_full' });
    expect(r4.state.player.fatiguePenalty).toBe(0);
    expect(r4.state.player.injuryPenalty).toBe(0);
    expect(r4.state.player.stamina).toBe(100);
    expect(r4.events[0]).toEqual({
      type: 'HEALED',
      healingId: 'heal_p3k_full',
      costRp: 3500,
      clearedFatigue: 50,
      clearedInjury: 50,
    });

    // Insufficient funds -> no-op
    const broke = dispatchAction({ ...injuredAgain, rupiah: 100 }, {
      type: 'BUY_HEALING',
      healingId: 'heal_p3k_full',
    });
    expect(broke.events).toHaveLength(0);
    expect(broke.state.rupiah).toBe(100);
  });

  it('handles Terjeblos sink trap QTE with time-scaled injury, sharp multiplier, boots/APD mitigation, and escape cooldown', () => {
    const base = createInitialState();

    // 1. Barefoot + Sharp cell -> pressesNeeded = 6, injuryRate = 4.5 * 1.9 = 8.55/sec
    const trapped = dispatchAction(base, {
      type: 'TRIGGER_SINK_TRAP',
      hasSharpInCell: true,
      depthMeters: 0.7,
    });
    expect(trapped.state.player.sinkTrap).toEqual({
      active: true,
      pressesDone: 0,
      pressesNeeded: 6,
      elapsedSec: 0,
      hasSharpInCell: true,
      accumulatedInjury: 0,
    });
    expect(trapped.events).toEqual([
      { type: 'SINK_TRAPPED', hasSharpInCell: true, pressesNeeded: 6 },
    ]);

    // Step 2s while trapped -> 17.1 injury added
    const ticked = stepSimulation(trapped.state, 2.0);
    expect(ticked.state.player.sinkTrap?.elapsedSec).toBeCloseTo(2.0, 5);
    expect(ticked.state.player.sinkTrap?.accumulatedInjury).toBeCloseTo(17.1, 5);
    expect(ticked.state.player.injuryPenalty).toBeCloseTo(17.1, 5);

    // Struggle 5 times -> still trapped; 6th press -> escapes with cooldown
    let cur = ticked.state;
    for (let i = 0; i < 5; i++) {
      const step = dispatchAction(cur, { type: 'STRUGGLE_SINK_TRAP' });
      expect(step.events).toHaveLength(0);
      expect(step.state.player.sinkTrap?.pressesDone).toBe(i + 1);
      cur = step.state;
    }
    const escaped = dispatchAction(cur, { type: 'STRUGGLE_SINK_TRAP' });
    expect(escaped.state.player.sinkTrap).toBeNull();
    expect(escaped.state.player.sinkCooldownSec).toBe(DEFAULT_WORLD_TUNING.sinkCooldownSec);
    expect(escaped.events).toHaveLength(1);
    expect(escaped.events[0]).toMatchObject({
      type: 'SINK_ESCAPED',
      totalInjuryAdded: expect.closeTo(17.1, 5),
    });

    // Cooldown prevents immediate re-trigger until decayed
    const blockedRetrigger = dispatchAction(escaped.state, {
      type: 'TRIGGER_SINK_TRAP',
      hasSharpInCell: false,
      depthMeters: 0.6,
    });
    expect(blockedRetrigger.state.player.sinkTrap).toBeNull();
    expect(blockedRetrigger.events).toHaveLength(0);

    // 2. Safety boots Lv.2 reduces pressesNeeded (max(3, 6-2)=4) & injuryRate (4.5 * 0.30 = 1.35/sec)
    const booted: GameState = {
      ...createInitialState(),
      tools: { ...createInitialState().tools, safety_boots: 2 },
    };
    const bootTrap = dispatchAction(booted, {
      type: 'TRIGGER_SINK_TRAP',
      hasSharpInCell: false,
      depthMeters: 0.6,
    });
    expect(bootTrap.state.player.sinkTrap?.pressesNeeded).toBe(4);
    const bootTick = stepSimulation(bootTrap.state, 2.0);
    expect(bootTick.state.player.injuryPenalty).toBeCloseTo(4.5 * (1 - 2 * 0.35) * 2.0, 5);

    // 3. Full APD negates sink trap injury completely
    const apdState: GameState = {
      ...createInitialState(),
      tools: { ...createInitialState().tools, apd_full: 1 },
    };
    const apdTrap = dispatchAction(apdState, {
      type: 'TRIGGER_SINK_TRAP',
      hasSharpInCell: true,
      depthMeters: 0.9,
    });
    const apdTick = stepSimulation(apdTrap.state, 3.0);
    expect(apdTick.state.player.injuryPenalty).toBe(0);
    expect(apdTick.state.player.sinkTrap?.accumulatedInjury).toBe(0);
  });

  it('advances persistent 24h clock across app closure via applyOfflineClockCatchup, rotates Daily Market Surge, and caps missed truck dumps at 5', () => {
    const startMs = 1_700_000_000_000;
    const base = createInitialState();
    const savedState: GameState = {
      ...base,
      clock: {
        ...base.clock!,
        dayNumber: 1,
        timeOfDayHours: 8.5,
        currentDayDurationSec: 86400,
        lastWallClockMs: startMs,
        dailySurgeGroup: 'C',
        dailySurgeMultiplier: 1.55,
      },
    };

    // 1. Short absence (10 real hours = 36,000s = 10 in-game hours -> 18:30 same day, 0 morning crossings)
    const shortRes = applyOfflineClockCatchup(savedState, startMs + 36_000_000);
    expect(shortRes.missedTruckDumps).toBe(0);
    expect(shortRes.state.clock?.dayNumber).toBe(1);
    expect(shortRes.state.clock?.timeOfDayHours).toBeCloseTo(18.5, 4);
    expect(shortRes.state.clock?.lastWallClockMs).toBe(startMs + 36_000_000);
    expect(shortRes.state.clock?.dailySurgeGroup).toBe('C');
    expect(shortRes.events).toHaveLength(0);

    // 2. Multi-day absence (50 real hours = 180,000s -> crosses 06:00 twice!)
    const multiRes = applyOfflineClockCatchup(savedState, startMs + 180_000_000);
    expect(multiRes.missedTruckDumps).toBe(2);
    expect(multiRes.state.clock?.dayNumber).toBe(3);
    expect(multiRes.state.clock?.timeOfDayHours).toBeCloseTo(10.5, 4);
    expect(multiRes.state.clock?.dailySurgeGroup).not.toBe('C');
    expect(multiRes.state.clock?.dailySurgeMultiplier).toBeGreaterThanOrEqual(1.5);
    expect(multiRes.state.clock?.dailySurgeMultiplier).toBeLessThanOrEqual(1.8);
    expect(multiRes.state.truck.arrivalCount).toBe(2);
    expect(multiRes.events.some((e) => e.type === 'NEW_DAY_SURGE')).toBe(true);
    expect(multiRes.events.filter((e) => e.type === 'TRUCK_ARRIVED')).toHaveLength(2);

    // 3. Weeks offline (e.g. 14 days real time) caps missedTruckDumps at 5 to avoid browser freeze
    const twoWeeksMs = 14 * 24 * 3600 * 1000;
    const hugeRes = applyOfflineClockCatchup(savedState, startMs + twoWeeksMs);
    expect(hugeRes.missedTruckDumps).toBe(5);
    expect(hugeRes.state.clock?.dayNumber).toBe(15);
    expect(hugeRes.state.truck.arrivalCount).toBe(5);
    expect(hugeRes.state.clock?.lastWallClockMs).toBe(startMs + twoWeeksMs);
  });

  it('computeCurrentDayDurationSec returns 86400s (24h) at start and 57600s (16h) when all 18 Tier 1+2 items are owned', () => {
    const state = createInitialState();
    expect(computeCurrentDayDurationSec(state)).toBe(86400);

    // Halfway: 9 of 18 items owned -> 72000s (20h)
    const midState: GameState = {
      ...state,
      bags: {
        ...state.bags,
        bag_organic: 1,
        bag_paper_textile: 1,
        bag_plastic: 1,
        bag_metal_glass: 1,
      },
      tools: {
        ...state.tools,
        rubber_gloves: 1,
        cutproof_gloves: 1,
        safety_boots: 1,
      },
      machines: {
        ...state.machines,
        washer: { ...state.machines.washer, level: 1 },
        composter: { ...state.machines.composter, level: 1 },
      },
    };
    expect(computeCurrentDayDurationSec(midState)).toBe(72000);

    // Full Tier 2: all 5 bags + 8 tools + 5 machines = 18/18 owned -> 57600s (16h)
    const fullState: GameState = {
      ...state,
      bags: {
        bag_organic: 1,
        bag_paper_textile: 1,
        bag_plastic: 1,
        bag_metal_glass: 1,
        bag_hazmat: 1,
      },
      tools: {
        rubber_gloves: 1,
        cutproof_gloves: 1,
        safety_boots: 1,
        sorting_hook: 1,
        hand_magnet: 1,
        handcart: 1,
        cargo_bike: 1,
        motor_cart: 1,
        pickup_truck: 1,
        mini_dump_truck: 1,
        respirator_mask: 1,
        hazmat_suit: 1,
        apd_full: 1,
      },
      machines: {
        washer: { ...state.machines.washer, level: 1 },
        composter: { ...state.machines.composter, level: 1 },
        crusher: { ...state.machines.crusher, level: 1 },
        thrift: { ...state.machines.thrift, level: 1 },
        press_rdf: { ...state.machines.press_rdf, level: 1 },
      },
    };
    expect(computeCurrentDayDurationSec(fullState)).toBe(57600);
  });
});
