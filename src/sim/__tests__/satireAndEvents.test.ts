import { describe, expect, it } from 'vitest';
import {
  DLH_ADIPURA_GRANT_RP,
  DLH_SIDAK_FINE_RP,
  MANUAL_NGULI_BOOST_MULT,
  RAIN_WASHER_BOOST_MULT,
  WHISTLE_BUFF_SEC,
  WHISTLE_RADIUS_M,
  WHISTLE_SPEED_MULT,
  WORKER_DAILY_WAGE_RP,
  WorkerStateCode,
  WorkerVehicleTier,
  addMassToPort,
  applyDailyWorkerWages,
  buildStaticNavGraph,
  createInitialFacilityWorld,
  createInitialWeatherState,
  createOfftakerContract,
  createWorkerSoAStore,
  dispatchIdleWorkers,
  evaluateDlhSidak,
  expireOverdueContracts,
  getWeatherModifiers,
  recordContractDelivery,
  repairWorkerFlatTire,
  setMachineLevel,
  spawnWorker,
  stepMachines,
  stepWeather,
  stepWorkerLocomotion,
  stepWorkerLogistics,
  triggerMandorWhistle,
  type LogisticsRoute,
} from '../index';

describe('Phase G — Satire, Micro-Drama, Mandor Whistle, Weather, DLH Sidak & Contracts', () => {
  it('G1: manual [E] nguli effort boosts active station processing speed by +60%', () => {
    const baseWorld = createInitialFacilityWorld();
    const boostWorld = createInitialFacilityWorld();
    setMachineLevel(baseWorld.machines.plastic_washer, 1);
    setMachineLevel(boostWorld.machines.plastic_washer, 1);

    addMassToPort(baseWorld.machines.plastic_washer.inbound, 'plastic_pet_dirty', 20);
    addMassToPort(boostWorld.machines.plastic_washer.inbound, 'plastic_pet_dirty', 20);

    stepMachines(baseWorld, 1.0);
    stepMachines(boostWorld, 1.0, {
      manualBoostStationId: 'plastic_washer',
      manualBoostMultiplier: MANUAL_NGULI_BOOST_MULT,
    });

    expect(baseWorld.machines.plastic_washer.status).toBe('PROCESSING');
    expect(boostWorld.machines.plastic_washer.status).toBe('PROCESSING');
    expect(boostWorld.machines.plastic_washer.progressSec).toBeCloseTo(
      baseWorld.machines.plastic_washer.progressSec * MANUAL_NGULI_BOOST_MULT,
      4,
    );
  });

  it('G2a: Peluit Mandor [V] wakes SLACKING_WARUNG within 35m and applies +25% speed buff', () => {
    const store = createWorkerSoAStore(8);
    const nav = buildStaticNavGraph();

    const nearIdx = spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART, x: 10, z: 0 });
    const farIdx = spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART, x: 100, z: 0 });
    store.state[nearIdx] = WorkerStateCode.SLACKING_WARUNG;
    store.state[farIdx] = WorkerStateCode.SLACKING_WARUNG;
    store.actionTimerSec[nearIdx] = 25;
    store.actionTimerSec[farIdx] = 25;

    const res = triggerMandorWhistle(store, 0, 0, WHISTLE_RADIUS_M, WHISTLE_BUFF_SEC);
    expect(res.wokenCount).toBe(1);
    expect(res.buffedCount).toBe(1);
    expect(store.state[nearIdx]).toBe(WorkerStateCode.IDLE);
    expect(store.whistleBuffSec[nearIdx]).toBe(WHISTLE_BUFF_SEC);
    expect(store.state[farIdx]).toBe(WorkerStateCode.SLACKING_WARUNG);
    expect(store.whistleBuffSec[farIdx]).toBe(0);

    // Verify buffed worker actually moves 25% faster
    const wUnbuffed = createWorkerSoAStore(4);
    const uIdx = spawnWorker(wUnbuffed, { vehicleTier: WorkerVehicleTier.HANDCART, x: 0, z: 0 });
    const bIdx = spawnWorker(wUnbuffed, { vehicleTier: WorkerVehicleTier.HANDCART, x: 0, z: 0 });
    wUnbuffed.state[uIdx] = WorkerStateCode.MOVE_TO_SOURCE;
    wUnbuffed.state[bIdx] = WorkerStateCode.MOVE_TO_SOURCE;
    wUnbuffed.targetX[uIdx] = 100;
    wUnbuffed.targetX[bIdx] = 100;
    wUnbuffed.whistleBuffSec[bIdx] = 10;

    stepWorkerLocomotion(wUnbuffed, nav, 1.0);
    expect(wUnbuffed.x[bIdx]).toBeCloseTo(wUnbuffed.x[uIdx] * WHISTLE_SPEED_MULT, 3);
  });

  it('G2b: CART_FLAT_TIRE repairs via [E] & HAZMAT_REFUSAL resolves after Worker PPE', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.hazmat_neutralizer, 1);
    addMassToPort(world.stagingPiles.staging_yard_central.buffer, 'hazmat_battery', 10);

    const store = createWorkerSoAStore(8);
    const nav = buildStaticNavGraph();
    const route: LogisticsRoute[] = [
      {
        routeId: 'b3_route',
        label: 'Hazmat to Neutralizer',
        source: { kind: 'staging_pile', pileId: 'staging_yard_central' },
        destination: { kind: 'machine_in', stationId: 'hazmat_neutralizer' },
        materialFilter: ['hazmat_battery'],
        priority: 1,
        minDispatchKg: 1,
        enabled: true,
      },
    ];

    const wIdx = spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART, x: 0, z: 0 });

    // Without Worker PPE -> HAZMAT_REFUSAL
    dispatchIdleWorkers(world, store, route, nav, undefined, { workerPpeUnlocked: false });
    expect(store.state[wIdx]).toBe(WorkerStateCode.HAZMAT_REFUSAL);

    // Unlock Worker PPE -> worker clears refusal and dispatches cleanly
    stepWorkerLogistics(world, store, route, nav, 0.5, {
      workerPpeUnlocked: true,
      deltaRupiah: 0,
      deltaClearedKg: 0,
    });
    expect(store.state[wIdx]).not.toBe(WorkerStateCode.HAZMAT_REFUSAL);

    // Flat tire repair via [E]
    store.state[wIdx] = WorkerStateCode.CART_FLAT_TIRE;
    store.carryKg[wIdx] = 12;
    store.x[wIdx] = 5;
    store.z[wIdx] = 5;
    const fixed = repairWorkerFlatTire(store, 6, 5, 7);
    expect(fixed).toBe(wIdx);
    expect(store.state[wIdx]).toBe(WorkerStateCode.MOVE_TO_DEST);
  });

  it('G2c: daily worker wages never drive Rupiah negative and trigger slacking on shortfall', () => {
    const store = createWorkerSoAStore(4);
    spawnWorker(store, { vehicleTier: WorkerVehicleTier.FOOT });
    spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART });

    const ok = applyDailyWorkerWages(100_000, store, WORKER_DAILY_WAGE_RP);
    expect(ok.shortfall).toBe(false);
    expect(ok.paidRp).toBe(2 * WORKER_DAILY_WAGE_RP);
    expect(ok.nextRupiah).toBe(100_000 - 2 * WORKER_DAILY_WAGE_RP);

    const broke = applyDailyWorkerWages(5_000, store, WORKER_DAILY_WAGE_RP);
    expect(broke.shortfall).toBe(true);
    expect(broke.nextRupiah).toBe(0);
    expect(broke.paidRp).toBe(5_000);
    expect(broke.slackingTriggered).toBe(2);
    expect(store.state[0]).toBe(WorkerStateCode.SLACKING_WARUNG);
  });

  it('G3a: HUJAN_DERAS_BEKASI slows non-motor carts by -20% and boosts washers by +25%', () => {
    let weather = createInitialWeatherState();
    weather = stepWeather(weather, 121).next; // CERAH -> MENDUNG
    expect(weather.kind).toBe('MENDUNG');
    weather = stepWeather(weather, 50).next; // MENDUNG -> HUJAN_DERAS_BEKASI
    expect(weather.kind).toBe('HUJAN_DERAS_BEKASI');

    const mod = getWeatherModifiers(weather.kind);
    expect(mod.nonMotorWorkerSpeedMult).toBeCloseTo(0.8, 3);
    expect(mod.washerSpeedMult).toBeCloseTo(RAIN_WASHER_BOOST_MULT, 3);

    // Washer +25% speed check
    const dryWorld = createInitialFacilityWorld();
    const rainWorld = createInitialFacilityWorld();
    setMachineLevel(dryWorld.machines.plastic_washer, 1);
    setMachineLevel(rainWorld.machines.plastic_washer, 1);
    addMassToPort(dryWorld.machines.plastic_washer.inbound, 'plastic_pet_dirty', 20);
    addMassToPort(rainWorld.machines.plastic_washer.inbound, 'plastic_pet_dirty', 20);
    stepMachines(dryWorld, 1.0, { weatherWasherMultiplier: 1.0 });
    stepMachines(rainWorld, 1.0, { weatherWasherMultiplier: mod.washerSpeedMult });
    expect(dryWorld.machines.plastic_washer.status).toBe('PROCESSING');
    expect(rainWorld.machines.plastic_washer.progressSec).toBeCloseTo(
      dryWorld.machines.plastic_washer.progressSec * 1.25,
      4,
    );

    // Non-motor cart -20% speed vs motor cart unaffected
    const store = createWorkerSoAStore(4);
    const nav = buildStaticNavGraph();
    const cart = spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART, x: 0, z: 0 });
    const motor = spawnWorker(store, { vehicleTier: WorkerVehicleTier.MOTOR_CART, x: 0, z: 0 });
    store.state[cart] = WorkerStateCode.MOVE_TO_SOURCE;
    store.state[motor] = WorkerStateCode.MOVE_TO_SOURCE;
    store.targetX[cart] = 100;
    store.targetX[motor] = 100;
    stepWorkerLocomotion(store, nav, 1.0, mod.nonMotorWorkerSpeedMult);
    expect(store.x[cart]).toBeCloseTo(store.speed[cart] * 0.8, 3);
    expect(store.x[motor]).toBeCloseTo(store.speed[motor], 3);
  });

  it('G3b: Sidak DLH awards Adipura Mini at >= 85 and fines below 60 every 3 days', () => {
    const early = evaluateDlhSidak(2, 95, 0);
    expect(early.triggered).toBe(false);

    const good = evaluateDlhSidak(3, 90, 0);
    expect(good.triggered).toBe(true);
    expect(good.outcome).toBe('ADIPURA_GRANT');
    expect(good.deltaRupiah).toBe(DLH_ADIPURA_GRANT_RP);

    const bad = evaluateDlhSidak(6, 45, good.nextLastSidakDay);
    expect(bad.triggered).toBe(true);
    expect(bad.outcome).toBe('FINE');
    expect(bad.deltaRupiah).toBe(-DLH_SIDAK_FINE_RP);
  });

  it('G3c: Offtaker contract tracks deliveries, pays completion bonus, and expires overdue', () => {
    const c = createOfftakerContract(1, 0);
    const partial = recordContractDelivery([c], c.materialId, c.targetKg * 0.5);
    expect(partial.bonusRp).toBe(0);
    expect(partial.next[0].status).toBe('ACTIVE');

    const done = recordContractDelivery(partial.next, c.materialId, c.targetKg * 0.6);
    expect(done.bonusRp).toBe(c.bonusPayoutRp);
    expect(done.completedIds).toContain(c.contractId);
    expect(done.next[0].status).toBe('COMPLETED');

    const late = createOfftakerContract(1, 1);
    const exp = expireOverdueContracts([late], late.deadlineDay + 1);
    expect(exp.expiredCount).toBe(1);
    expect(exp.next[0].status).toBe('EXPIRED');
  });
});
