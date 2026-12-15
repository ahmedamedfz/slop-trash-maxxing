import { describe, expect, it } from 'vitest';
import { getMachineHopperCapacity } from '../config/machines';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import {
  createInitialState,
  dispatchAction,
  getNetRateStats,
  stepSimulation,
} from '../engine';
import { calculateOfflineProgress } from '../offline';
import { getPlayerMoveSpeed } from '../tagEngine';
import { INITIAL_MOUNTAIN_KG, type GameState } from '../types';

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
  it('initializes clean starter state with 120 dense trash nodes mixed on TRASH_HEAPS', () => {
    const state = createInitialState(() => 0.5);
    expect(state.rupiah).toBe(0);
    expect(state.mountainRemainingKg).toBe(INITIAL_MOUNTAIN_KG);
    expect(state.player.x).toBe(0);
    expect(state.player.z).toBe(4.5);
    expect(state.player.facingYaw).toBe(0);
    expect(state.player.dirtyFeedbackTimerSec).toBe(0);
    expect(state.truck.countdownSec).toBe(90);
    expect(state.truck.dumpTonPerArrival).toBe(8);
    expect(state.worldTrash).toHaveLength(120);
    expect(state.machines.composter.mode).toBe('compost');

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
    expect(res.state.rupiah).toBe(2400);
    expect(res.state.inventory.plastic_pet_clear).toBeUndefined();
    expect(res.state.inventory.plastic_pet_dirty?.count).toBe(2);
    expect(res.events).toContainEqual(
      expect.objectContaining({
        type: 'SOLD_AT_LOAK',
        rp: 2400,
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
    expect(getPlayerMoveSpeed(hit.state)).toBeCloseTo(5.2 * 0.35, 5);
    const blocked = dispatchAction(hit.state, { type: 'PICK_TRASH', uid: 'shards_1' });
    expect(blocked.events[0]).toMatchObject({ type: 'PICKUP_REJECTED', reason: 'EXHAUSTED' });

    // Stepping simulation 2.1s recovers exhaustion & regenerates stamina (no soft-lock)
    const recovered = stepSimulation(hit.state, 2.1);
    expect(recovered.state.player.exhaustedTimerSec).toBe(0);
    expect(recovered.state.player.stamina).toBeGreaterThan(20);
    expect(getPlayerMoveSpeed(recovered.state)).toBeCloseTo(5.2, 5);

    const canPickAgain = dispatchAction(recovered.state, { type: 'PICK_TRASH', uid: 'shards_1' });
    expect(canPickAgain.events[0]).toMatchObject({ type: 'PICKED_TRASH', itemId: 'glass_shards' });
  });

  it('triggers minor recoil and -14 stamina hit when pressing PICK_TRASH on Sharp item with locked bag', () => {
    let state = createInitialState();
    // bag_metal_glass is Lv.0 (locked) and cutproof_gloves is Lv.0
    state = withTrashNode(state, 'locked_iron', 'metal_iron');

    const res = dispatchAction(state, { type: 'PICK_TRASH', uid: 'locked_iron' });
    expect(res.events).toEqual([
      { type: 'PICKUP_REJECTED', reason: 'BAG_LOCKED', itemId: 'metal_iron' },
    ]);
    expect(res.state.inventory.metal_iron).toBeUndefined();
    expect(res.state.worldTrash.some((n) => n.uid === 'locked_iron')).toBe(true);
    expect(res.state.player.stamina).toBe(86);
    expect(res.state.player.recoilTimerSec).toBeGreaterThan(0);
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
      // 4400 * 0.3 * 1.5 = 1980 Rp
      expect(stepped.state.rupiah).toBe(1980);
      expect(stepped.events).toContainEqual(
        expect.objectContaining({
          type: 'MACHINE_PAYOUT',
          machineId: 'washer',
          rp: 1980,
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
      // Expected washed synergy payout: round(4400 * 0.3 * 3.0 * 1.0 * 1.45) = 5742 Rp
      expect(step1.state.machines.press_rdf.queue[0].payoutRp).toBe(5742);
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
      // Clothes synergy payout: round(3500 * 0.7 * 3.4 * 1.0 * 1.5) = 12495 Rp
      expect(step3.state.rupiah).toBe(5742 + 12495);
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
      // Fallback auto-sell: round(2200 * 0.35 * 1.4) = 1078 Rp
      expect(stepped.state.rupiah).toBe(1078);
      expect(stepped.events).toContainEqual(
        expect.objectContaining({
          type: 'MACHINE_PAYOUT',
          machineId: 'washer',
          rp: 1078,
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

    // Trigger truck inflow via countdown reaching 0
    const beforeMountain = r5.state.mountainRemainingKg;
    const afterTruck = stepSimulation(r5.state, 90);
    expect(afterTruck.state.truck.arrivalCount).toBe(1);
    expect(afterTruck.state.truck.activeAnimationSec).toBe(10);
    expect(afterTruck.state.mountainRemainingKg).toBe(beforeMountain + 8_000);
    expect(afterTruck.events).toContainEqual({
      type: 'TRUCK_ARRIVED',
      arrivalCount: 1,
      tonsAdded: 8,
    });

    // Net rate stats stay intentionally net-negative
    const stats = getNetRateStats(afterTruck.state);
    expect(stats.inflowKgPerMin).toBeCloseTo((8000 / 90) * 60, 2);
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

  it('replenishes world trash up to 110 when active nodes drop below 75', () => {
    const state = createInitialState();
    const depleted: GameState = {
      ...state,
      worldTrash: state.worldTrash.slice(0, 60),
    };
    const stepped = stepSimulation(depleted, 0.5);
    expect(stepped.state.worldTrash.length).toBe(110);
  });
});
