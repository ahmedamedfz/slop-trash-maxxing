import { describe, expect, it } from 'vitest';
import { BAG_DEFS, TOOL_DEFS } from '../config/upgrades';
import { PHASE1_ACTIVE_WASTE, WASTE_CATALOG } from '../config/wasteCatalog';
import {
  addMassToPort,
  createInitialFacilityWorld,
  removeMassFromPort,
  setMachineLevel,
  transferMass,
} from '../ecs/facilityWorld';
import { stepMachines } from '../ecs/machineSystem';
import { buildStaticNavGraph } from '../ecs/navGraph';
import { WorkerVehicleTier, type LogisticsRoute } from '../ecs/types';
import {
  createWorkerSoAStore,
  spawnWorker,
  stepWorkerLogistics,
  type WorkerTransferContext,
} from '../ecs/workerSystem';
import { createInitialState, dispatchAction, stepSimulation } from '../engine';
import {
  DLH_FINE_AMOUNT_RP,
  NGULI_FOOT_FATIGUE_MULT,
  NGULI_FOOT_SPEED_MULT,
  computeNguliEncumbrance,
  stepEnvironmentHazard,
} from '../nguliCargo';
import { PhysicalPileStore, createPileStoreLandfillAdapter } from '../pileStore';

describe('Phase F: Unification, 23/23 Awakening, B3 Hazard & Nguli Cargo (F0-F5)', () => {
  it('activates all 23/23 waste items, bag_hazmat, respirator_mask, and hazmat_suit', () => {
    expect(WASTE_CATALOG).toHaveLength(23);
    expect(PHASE1_ACTIVE_WASTE).toHaveLength(23);
    expect(BAG_DEFS.bag_hazmat.enabledInPhase1).toBe(true);
    expect(TOOL_DEFS.respirator_mask).toBeDefined();
    expect(TOOL_DEFS.hazmat_suit).toBeDefined();
  });

  it('applies EnvironmentHazardSystem decay for stored Group E B3 and triggers DLH fine below 50', () => {
    let state = createInitialState();
    state = {
      ...state,
      rupiah: 50_000,
      environmentScore: 50.05,
      inventory: {
        hazmat_battery: { itemId: 'hazmat_battery', count: 50, washedCount: 50 }, // 20 kg toxic
      },
    };

    const res = stepEnvironmentHazard(state, 1.0, null);
    expect(res.hazardousKg).toBeGreaterThan(0);
    expect(res.scoreDelta).toBeLessThan(0);
    expect(res.dlhFineTriggered).toBe(true);
    expect(res.dlhFineRp).toBe(DLH_FINE_AMOUNT_RP);
  });

  it('applies nguli encumbrance (-45% speed, 2x fatigue) bare-handed and restores it with carts', () => {
    const bareBale = computeNguliEncumbrance({ materialId: 'mat_pet_bale', kg: 25 }, {});
    expect(bareBale.isHeavy).toBe(true);
    expect(bareBale.speedMultiplier).toBe(NGULI_FOOT_SPEED_MULT);
    expect(bareBale.fatigueMultiplier).toBe(NGULI_FOOT_FATIGUE_MULT);

    const handcartBale = computeNguliEncumbrance(
      { materialId: 'mat_pet_bale', kg: 25 },
      { handcart: 1 },
    );
    expect(handcartBale.hasCart).toBe(true);
    expect(handcartBale.speedMultiplier).toBe(1.0);
    expect(handcartBale.fatigueMultiplier).toBeLessThan(1.0);

    const motorBale = computeNguliEncumbrance(
      { materialId: 'mat_pet_bale', kg: 25 },
      { motor_cart: 1 },
    );
    expect(motorBale.speedMultiplier).toBeGreaterThan(1.0);
    expect(motorBale.maxCargoKg).toBe(350);
  });

  it('prevents double-stepping FacilityEcsWorld when skipFacilityStep is true', () => {
    let state = createInitialState();
    state = { ...state, rupiah: 100_000 };
    state = dispatchAction(state, { type: 'BUY_STATION_UPGRADE', stationId: 'plastic_washer' }).state;
    state = dispatchAction(state, {
      type: 'DEPOSIT_PORT',
      portId: 'plastic_washer:in',
      materialId: 'plastic_pet_dirty',
      kg: 5,
    }).state;

    const skipped = stepSimulation(state, 10, undefined, { skipFacilityStep: true }).state;
    expect(skipped.facilityWorld?.stations.plastic_washer?.inStacks?.plastic_pet_dirty).toBeCloseTo(5, 5);
    expect(skipped.facilityWorld?.stations.plastic_washer?.outStacks?.mat_pet_washed ?? 0).toBe(0);
  });

  it('connects live PhysicalPileStore via createPileStoreLandfillAdapter so workers excavate real items', () => {
    const pile = new PhysicalPileStore({ initialCapacity: 512 });
    const spawned = pile.spawnObject('plastic_pet_dirty', -446, 0.5, -44, {
      asleep: true,
      isDumped: true,
    });
    expect(spawned).toBeGreaterThanOrEqual(0);
    const beforeAlive = pile.aliveCount;
    const beforeWeight = pile.totalWeightKg;

    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_real_pile',
        label: 'Real ZONA1 -> Washer',
        source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
        destination: { kind: 'machine_in', stationId: 'plastic_washer' },
        materialFilter: ['plastic_pet_dirty'],
        priority: 1,
        minDispatchKg: 0.1,
        enabled: true,
      },
    ];

    const workers = createWorkerSoAStore(2);
    spawnWorker(workers, {
      vehicleTier: WorkerVehicleTier.FOOT,
      x: -446,
      z: -44,
      assignedRouteIdx: 0,
    });

    const ctx: WorkerTransferContext = {
      pileStore: createPileStoreLandfillAdapter(pile),
      deltaRupiah: 0,
      deltaClearedKg: 0,
    };

    for (let t = 0; t < 400; t++) {
      stepWorkerLogistics(world, workers, routes, navGraph, 0.25, ctx);
      if (pile.aliveCount < beforeAlive) break;
    }

    expect(pile.aliveCount).toBeLessThan(beforeAlive);
    expect(pile.totalWeightKg).toBeLessThan(beforeWeight);
    expect(ctx.deltaClearedKg).toBeGreaterThan(0);
  });

  it('completes End-to-End progression smoke test (Rp 0 -> PET 4-stage -> nguli bale -> worker)', () => {
    let state = createInitialState();
    expect(state.rupiah).toBe(0);

    // Bootstrap early cash by picking & selling clear PET
    state = {
      ...state,
      worldTrash: [
        { uid: 'smoke_pet_1', itemId: 'plastic_pet_clear', x: -460, z: -20, rotY: 0, scale: 1 },
      ],
    };
    const pick = dispatchAction(state, { type: 'PICK_TRASH', uid: 'smoke_pet_1' });
    expect(pick.events.some((e) => e.type === 'PICKED_TRASH')).toBe(true);
    state = pick.state;

    const sell = dispatchAction(state, { type: 'SELL_AT_LOAK', mode: 'all' });
    expect(sell.state.rupiah).toBeGreaterThan(0);

    // Simulate unlocking 3 stations (washer, baler, shredder) and running 4-stage PET physically
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);
    setMachineLevel(world.machines.hydraulic_baler, 1);
    setMachineLevel(world.machines.plastic_shredder, 1);

    addMassToPort(world.machines.plastic_washer.inbound, 'plastic_pet_dirty', 30);
    for (let i = 0; i < 6; i++) stepMachines(world, 5);
    transferMass(
      world.machines.plastic_washer.outbound,
      world.machines.hydraulic_baler.inbound,
      'mat_pet_washed',
      25,
    );
    stepMachines(world, 6);
    expect(world.machines.hydraulic_baler.outbound.stacks.mat_pet_bale).toBeCloseTo(25, 5);

    // Hoist 25 kg bale onto player's physical carriedCargo (nguli!)
    const hoistedKg = removeMassFromPort(
      world.machines.hydraulic_baler.outbound,
      'mat_pet_bale',
      25,
    );
    state = {
      ...state,
      player: {
        ...state.player,
        carriedCargo: { materialId: 'mat_pet_bale', kg: hoistedKg },
      },
    };
    const enc = computeNguliEncumbrance(state.player.carriedCargo, state.tools);
    expect(enc.speedMultiplier).toBe(NGULI_FOOT_SPEED_MULT);

    // Deliver carried bale to shredder inbound
    const delivered = addMassToPort(
      world.machines.plastic_shredder.inbound,
      state.player.carriedCargo!.materialId,
      state.player.carriedCargo!.kg,
    );
    expect(delivered).toBeCloseTo(25, 5);
    stepMachines(world, 12);
    expect(world.machines.plastic_shredder.outbound.stacks.mat_pet_flakes).toBeCloseTo(23.5, 5);
  });
});
