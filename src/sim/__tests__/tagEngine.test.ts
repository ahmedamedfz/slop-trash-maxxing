import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_TUNING } from '../config/gameConfig';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import { createInitialState } from '../engine';
import {
  computeCurrentDayDurationSec,
  evaluateLapakSell,
  evaluateMachineCompatibility,
  evaluatePickup,
  getBagCapacity,
  getBagUsedCount,
  getEffectiveMaxStamina,
  getNearbyTrashItems,
  getPickupRadius,
  getPlayerMoveSpeed,
  getVehicleCapacityMultiplier,
} from '../tagEngine';

describe('tagEngine', () => {
  describe('capacity, speed, and pickup radius helpers', () => {
    it('computes vehicle capacity multiplier and bag capacities across levels', () => {
      const state = createInitialState();
      expect(getVehicleCapacityMultiplier(state.tools)).toBe(1);
      // Bare hands: bag_plastic Lv.0 holds 1, other bags hold 0
      expect(getBagCapacity(state, 'bag_plastic')).toBe(1);
      expect(getBagCapacity(state, 'bag_paper_textile')).toBe(0);
      expect(getBagCapacity(state, 'bag_organic')).toBe(0);

      // Unlock bag_plastic Lv.1 (cap 2) + handcart (x2.5 = 5) + motor_cart (x5 = 10)
      state.bags.bag_plastic = 1;
      expect(getBagCapacity(state, 'bag_plastic')).toBe(2);

      state.tools.handcart = 1;
      expect(getVehicleCapacityMultiplier(state.tools)).toBe(2.5);
      expect(getBagCapacity(state, 'bag_plastic')).toBe(5);

      state.tools.motor_cart = 1;
      expect(getVehicleCapacityMultiplier(state.tools)).toBe(5);
      expect(getBagCapacity(state, 'bag_plastic')).toBe(10);
    });

    it('counts bag usage across multiple item types belonging to the same bag', () => {
      const state = createInitialState();
      state.inventory.plastic_pet_clear = { itemId: 'plastic_pet_clear', count: 2, washedCount: 2 };
      state.inventory.plastic_pet_dirty = { itemId: 'plastic_pet_dirty', count: 3, washedCount: 0 };
      state.inventory.paper_cardboard = { itemId: 'paper_cardboard', count: 4, washedCount: 4 };

      expect(getBagUsedCount(state, 'bag_plastic')).toBe(5);
      expect(getBagUsedCount(state, 'bag_paper_textile')).toBe(4);
      expect(getBagUsedCount(state, 'bag_organic')).toBe(0);
    });

    it('computes move speed with boots, motor_cart, and exhaustion penalty', () => {
      const state = createInitialState();
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(8.2, 5);

      state.tools.safety_boots = 2; // +40% (M1.3 Lv.1-3 scaling: +20%/+40%/+60%)
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(8.2 * 1.4, 5);

      state.tools.motor_cart = 1; // 18.0 m/s motor cart speed
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(18.0, 5);

      state.player.exhaustedTimerSec = 1.5;
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(18.0 * 0.35, 5);
    });

    it('computes pickup radius with sorting_hook and Metallic hand_magnet bonus', () => {
      const state = createInitialState();
      const pet = WASTE_BY_ID.plastic_pet_clear;
      const can = WASTE_BY_ID.metal_aluminum;

      expect(getPickupRadius(state, pet)).toBeCloseTo(2.1, 5);
      state.tools.sorting_hook = 2; // +1.2
      state.tools.hand_magnet = 2; // +2.8 for Metallic only

      expect(getPickupRadius(state, pet)).toBeCloseTo(3.3, 5);
      expect(getPickupRadius(state, can)).toBeCloseTo(6.1, 5);
    });
  });

  describe('Review Focus 2: Bare-Hands & Separate-Bag Enforcement', () => {
    it('allows 1 clear PET bottle bare-handed, rejects 2nd bottle and other waste types', () => {
      const state = createInitialState();
      const petClear = WASTE_BY_ID.plastic_pet_clear;
      const petDirty = WASTE_BY_ID.plastic_pet_dirty;
      const cardboard = WASTE_BY_ID.paper_cardboard;
      const veg = WASTE_BY_ID.organic_veg;
      const ewaste = WASTE_BY_ID.hazmat_ewaste;

      // 1st clear PET bottle allowed
      expect(evaluatePickup(state, petClear)).toEqual({
        allowed: true,
        staminaCost: 0,
        triggersRecoil: false,
      });

      // Holding 1 clear PET bottle blocks 2nd bottle
      state.inventory.plastic_pet_clear = { itemId: 'plastic_pet_clear', count: 1, washedCount: 1 };
      expect(evaluatePickup(state, petClear).allowed).toBe(false);
      expect(evaluatePickup(state, petClear).reason).toBe('BAG_FULL');

      // Empty hands still rejects dirty PET bare-handed
      state.inventory = {};
      expect(evaluatePickup(state, petDirty).allowed).toBe(false);
      expect(evaluatePickup(state, petDirty).reason).toBe('BARE_HANDS_ONLY_PET');

      // Cardboard & veg require their separate bags
      expect(evaluatePickup(state, cardboard).reason).toBe('BAG_LOCKED');
      expect(evaluatePickup(state, veg).reason).toBe('BAG_LOCKED');

      // Toxic blocked in Phase 1
      expect(evaluatePickup(state, ewaste).reason).toBe('TOXIC_BLOCKED');
    });
  });

  describe('Review Focus 3: Sharp & Dirty stamina hazards and exhaustion', () => {
    it('applies Sharp stamina hit + recoil without cutproof_gloves, mitigated by PPE', () => {
      const state = createInitialState();
      state.bags.bag_metal_glass = 1;
      state.bags.bag_plastic = 1;

      const iron = WASTE_BY_ID.metal_iron;
      const shards = WASTE_BY_ID.glass_shards;
      const dirtyPet = WASTE_BY_ID.plastic_pet_dirty;

      // Unprotected Sharp pickup
      expect(evaluatePickup(state, iron)).toEqual({
        allowed: true,
        staminaCost: 28,
        triggersRecoil: true,
      });
      expect(evaluatePickup(state, shards)).toEqual({
        allowed: true,
        staminaCost: 28,
        triggersRecoil: true,
      });

      // Unprotected Dirty pickup
      expect(evaluatePickup(state, dirtyPet)).toEqual({
        allowed: true,
        staminaCost: 8,
        triggersRecoil: false,
      });

      // Rubber gloves reduces Dirty cost to 2
      state.tools.rubber_gloves = 1;
      expect(evaluatePickup(state, dirtyPet).staminaCost).toBe(2);

      // Cutproof gloves eliminates Sharp penalty & recoil
      state.tools.cutproof_gloves = 1;
      expect(evaluatePickup(state, iron)).toEqual({
        allowed: true,
        staminaCost: 0,
        triggersRecoil: false,
      });

      // Full APD eliminates all stamina drain
      state.tools.apd_full = 1;
      expect(evaluatePickup(state, dirtyPet).staminaCost).toBe(0);

      // Exhausted blocks pickup
      state.player.exhaustedTimerSec = 1.0;
      expect(evaluatePickup(state, iron).allowed).toBe(false);
      expect(evaluatePickup(state, iron).reason).toBe('EXHAUSTED');
    });
  });

  describe('Review Focus 1: Accidental -60% Dirty Dump at Lapak Loak', () => {
    it('skips Dirty items in clean_only mode and applies -60% penalty in all mode', () => {
      const state = createInitialState();
      state.inventory = {
        plastic_pet_clear: { itemId: 'plastic_pet_clear', count: 2, washedCount: 2 },
        plastic_pet_dirty: { itemId: 'plastic_pet_dirty', count: 2, washedCount: 0 },
        organic_veg: { itemId: 'organic_veg', count: 3, washedCount: 3 },
        plastic_sachet: { itemId: 'plastic_sachet', count: 2, washedCount: 0 },
        textile_clothes: { itemId: 'textile_clothes', count: 1, washedCount: 0 },
      };

      const cleanOnly = evaluateLapakSell(state, 'clean_only');
      expect(cleanOnly.soldItems).toHaveLength(1);
      expect(cleanOnly.soldItems[0].itemId).toBe('plastic_pet_clear');
      // Day 1 has Daily Market Surge on Group C (1.55x): round(2 * 0.15kg * 5200 * 1.55) = 2418 Rp
      expect(cleanOnly.totalRp).toBe(2418);
      expect(cleanOnly.dirtyPenaltyApplied).toBe(false);
      expect(cleanOnly.rejectedOrganicCount).toBe(3);

      const sellAll = evaluateLapakSell(state, 'all');
      expect(sellAll.soldItems).toHaveLength(2);
      expect(sellAll.dirtyPenaltyApplied).toBe(true);
      // Dirty PET (Group C, 1.55x surge): round(2 * 0.25kg * 4400 * 0.4 * 1.55) = 1364 Rp -> total 3782 Rp
      expect(sellAll.totalRp).toBe(2418 + 1364);
      expect(sellAll.rejectedOrganicCount).toBe(3);

      // Non-surge group (Group B) gets base 1.0x payout without surge bonus
      state.inventory.paper_cardboard = { itemId: 'paper_cardboard', count: 2, washedCount: 2 };
      const groupB = evaluateLapakSell(state, 'group', 'B');
      expect(groupB.soldItems).toHaveLength(1);
      expect(groupB.soldItems[0].itemId).toBe('paper_cardboard');
      // 2 * 1.8kg * 2800 = 10080 Rp (no surge)
      expect(groupB.totalRp).toBe(10080);
      expect(groupB.dirtyPenaltyApplied).toBe(false);

      // Switching dailySurgeGroup to B applies multiplier to Group B and removes it from Group C
      state.clock = { ...state.clock!, dailySurgeGroup: 'B', dailySurgeMultiplier: 1.75 };
      expect(evaluateLapakSell(state, 'group', 'B').totalRp).toBe(Math.round(10080 * 1.75));
      expect(evaluateLapakSell(state, 'group', 'C').totalRp).toBe(1560 + 880);
    });
  });

  describe('evaluateMachineCompatibility', () => {
    it('enforces Layer 1 tags and Layer 2 recipes including Composter modes', () => {
      const veg = WASTE_BY_ID.organic_veg;
      const bone = WASTE_BY_ID.organic_bone;
      const dirtyPet = WASTE_BY_ID.plastic_pet_dirty;
      const ewaste = WASTE_BY_ID.hazmat_ewaste;

      // Composter compost vs maggot mode
      const compostRecipe = evaluateMachineCompatibility(veg, 'composter', 'compost');
      const maggotRecipe = evaluateMachineCompatibility(veg, 'composter', 'maggot');
      expect(compostRecipe?.outputId).toBe('basic_compost');
      expect(maggotRecipe?.outputId).toBe('dried_maggot');

      // Bone has Hard tag -> excluded from Composter, accepted by Crusher
      expect(evaluateMachineCompatibility(bone, 'composter', 'compost')).toBeNull();
      expect(evaluateMachineCompatibility(bone, 'crusher')?.outputId).toBe('bone_meal');

      // Dirty PET accepted by Washer (chains to press_rdf) and press_rdf
      const washerRecipe = evaluateMachineCompatibility(dirtyPet, 'washer');
      expect(washerRecipe?.chainToMachineId).toBe('press_rdf');
      expect(evaluateMachineCompatibility(dirtyPet, 'press_rdf')?.washedSynergyMultiplier).toBe(1.45);

      // Toxic excluded from all machines
      expect(evaluateMachineCompatibility(ewaste, 'thrift')).toBeNull();
    });
  });

  describe('getNearbyTrashItems (Needle in a Haystack & QoL Upgrade Synergy)', () => {
    it('returns ALL nearby items including locked/unpickable ones sorted purely by distance at Lv.0', () => {
      const state = createInitialState();
      state.worldTrash = [
        { uid: 'n_iron', itemId: 'metal_iron', x: 0.6, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_dirty', itemId: 'plastic_pet_dirty', x: 1.2, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_pet', itemId: 'plastic_pet_clear', x: 2.0, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_card', itemId: 'paper_cardboard', x: 2.5, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_toxic', itemId: 'hazmat_ewaste', x: 3.0, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_far', itemId: 'plastic_pet_clear', x: 4.5, z: 0, rotY: 0, scale: 1 },
      ];

      const nearby = getNearbyTrashItems(state, 0, 0);
      // Base radius at Lv.0 is 3.2 -> excludes n_far (4.5), includes all 5 within 3.2
      expect(nearby.map((c) => c.node.uid)).toEqual([
        'n_iron',
        'n_dirty',
        'n_pet',
        'n_card',
        'n_toxic',
      ]);

      // Locked/unpickable items MUST NOT be filtered out
      expect(nearby[0].canPick).toBe(false);
      expect(nearby[0].blockReason).toBe('BAG_LOCKED');
      expect(nearby[0].hazardWarning).toBe('sharp');
      expect(nearby[0].prioritized).toBe(false);

      expect(nearby[1].canPick).toBe(false);
      expect(nearby[1].blockReason).toBe('BARE_HANDS_ONLY_PET');
      expect(nearby[1].hazardWarning).toBe('dirty');
      expect(nearby[1].prioritized).toBe(false);

      expect(nearby[2].canPick).toBe(true);
      expect(nearby[2].blockReason).toBeUndefined();
      expect(nearby[2].hazardWarning).toBeNull();
      expect(nearby[2].prioritized).toBe(false);

      expect(nearby[4].canPick).toBe(false);
      expect(nearby[4].blockReason).toBe('TOXIC_BLOCKED');
      expect(nearby[4].hazardWarning).toBe('toxic');
    });

    it('elevates all canPick items with prioritized: true when sorting_hook >= 2', () => {
      const state = createInitialState();
      state.tools.sorting_hook = 2; // radius = 3.2 + 1.1 = 4.3
      state.worldTrash = [
        { uid: 'n_card_close', itemId: 'paper_cardboard', x: 0.5, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_pet_far', itemId: 'plastic_pet_clear', x: 3.8, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_veg_mid', itemId: 'organic_veg', x: 1.5, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_pet_mid', itemId: 'plastic_pet_clear', x: 2.2, z: 0, rotY: 0, scale: 1 },
      ];

      const nearby = getNearbyTrashItems(state, 0, 0);
      expect(nearby.map((c) => c.node.uid)).toEqual([
        'n_pet_mid',
        'n_pet_far',
        'n_card_close',
        'n_veg_mid',
      ]);
      expect(nearby[0].prioritized).toBe(true);
      expect(nearby[1].prioritized).toBe(true);
      expect(nearby[2].prioritized).toBe(false);
      expect(nearby[3].prioritized).toBe(false);
    });

    it('extends Metallic range and elevates pickable Metallic items when hand_magnet >= 1', () => {
      const state = createInitialState();
      state.bags.bag_metal_glass = 1;
      state.tools.hand_magnet = 1; // base 3.2, Metallic 4.55
      state.tools.cutproof_gloves = 1;
      state.worldTrash = [
        { uid: 'n_card_close', itemId: 'paper_cardboard', x: 0.8, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_pet_close', itemId: 'plastic_pet_clear', x: 1.0, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_can_far', itemId: 'metal_aluminum', x: 4.2, z: 0, rotY: 0, scale: 1 },
        { uid: 'n_iron_mid', itemId: 'metal_iron', x: 2.4, z: 0, rotY: 0, scale: 1 },
      ];

      const nearby = getNearbyTrashItems(state, 0, 0);
      expect(nearby.map((c) => c.node.uid)).toEqual([
        'n_iron_mid',
        'n_can_far',
        'n_card_close',
        'n_pet_close',
      ]);
      expect(nearby[0].prioritized).toBe(true);
      expect(nearby[0].hazardWarning).toBeNull(); // cutproof_gloves clears sharp warning
      expect(nearby[1].prioritized).toBe(true);
      expect(nearby[2].prioritized).toBe(false);
      expect(nearby[3].prioritized).toBe(false);
    });
  });

  describe('getEffectiveMaxStamina (Fatigue + Injury Caps)', () => {
    it('subtracts fatiguePenalty and injuryPenalty from maxStamina and clamps to minEffectiveMaxStamina', () => {
      const state = createInitialState();
      expect(getEffectiveMaxStamina(state)).toBe(100);

      state.player.fatiguePenalty = 20;
      expect(getEffectiveMaxStamina(state)).toBe(80);

      state.player.injuryPenalty = 18;
      expect(getEffectiveMaxStamina(state)).toBe(62);

      // Combined penalty exceeding maxStamina - minEffectiveMaxStamina clamps at floor (35)
      state.player.fatiguePenalty = 55;
      state.player.injuryPenalty = 45;
      expect(getEffectiveMaxStamina(state)).toBe(DEFAULT_WORLD_TUNING.minEffectiveMaxStamina);
      expect(getEffectiveMaxStamina(state)).toBe(35);

      // Respects custom tuning floor
      expect(
        getEffectiveMaxStamina(state, { ...DEFAULT_WORLD_TUNING, minEffectiveMaxStamina: 25 }),
      ).toBe(25);
    });
  });

  describe('computeCurrentDayDurationSec (True 1:1 real-time 24h -> 16h cycle)', () => {
    it('starts at baseDayDurationSec (86400s) and scales linearly to minDayDurationSec (57600s) at 18/18 Tier 1+2 ownership', () => {
      const state = createInitialState();
      const baseDur = computeCurrentDayDurationSec(state);
      expect(baseDur).toBe(86400);

      // Owning 3 of 18 items shrinks day duration linearly
      state.bags.bag_plastic = 3;
      state.tools.sorting_hook = 2;
      state.machines.washer.level = 2;
      const midDur = computeCurrentDayDurationSec(state);
      expect(midDur).toBe(Math.round(86400 - (3 / 18) * (86400 - 57600)));
      expect(midDur).toBeLessThan(baseDur);
      expect(midDur).toBeGreaterThan(57600);

      // Owning all 18 Tier 1 + Tier 2 items hits exact minDayDurationSec (57600s)
      for (const k of Object.keys(state.bags) as Array<keyof typeof state.bags>) {
        state.bags[k] = 1;
      }
      for (const k of Object.keys(state.tools) as Array<keyof typeof state.tools>) {
        state.tools[k] = 1;
      }
      for (const m of Object.values(state.machines)) {
        m.level = 1;
      }
      expect(computeCurrentDayDurationSec(state)).toBe(57600);
    });
  });
});
