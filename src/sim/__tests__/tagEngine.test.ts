import { describe, expect, it } from 'vitest';
import { WASTE_BY_ID } from '../config/wasteCatalog';
import { createInitialState } from '../engine';
import {
  evaluateLapakSell,
  evaluateMachineCompatibility,
  evaluatePickup,
  getBagCapacity,
  getBagUsedCount,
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
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(5.2, 5);

      state.tools.safety_boots = 2; // +50%
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(5.2 * 1.5, 5);

      state.tools.motor_cart = 1; // +50%
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(5.2 * 2.0, 5);

      state.player.exhaustedTimerSec = 1.5;
      expect(getPlayerMoveSpeed(state)).toBeCloseTo(5.2 * 2.0 * 0.35, 5);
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
      // 2 * 0.25kg * 4800 = 2400 Rp
      expect(cleanOnly.totalRp).toBe(2400);
      expect(cleanOnly.dirtyPenaltyApplied).toBe(false);
      expect(cleanOnly.rejectedOrganicCount).toBe(3);

      const sellAll = evaluateLapakSell(state, 'all');
      expect(sellAll.soldItems).toHaveLength(2);
      expect(sellAll.dirtyPenaltyApplied).toBe(true);
      // Dirty PET: 2 * 0.3kg * 4400 * 0.4 = 1056 Rp -> total 3456 Rp
      expect(sellAll.totalRp).toBe(2400 + 1056);
      expect(sellAll.rejectedOrganicCount).toBe(3);

      // Group filter sells only matching WasteGroup
      state.inventory.paper_cardboard = { itemId: 'paper_cardboard', count: 2, washedCount: 2 };
      const groupB = evaluateLapakSell(state, 'group', 'B');
      expect(groupB.soldItems).toHaveLength(1);
      expect(groupB.soldItems[0].itemId).toBe('paper_cardboard');
      expect(groupB.dirtyPenaltyApplied).toBe(false);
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
});
