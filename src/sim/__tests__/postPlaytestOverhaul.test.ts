import { describe, expect, it } from 'vitest';
import {
  STATION_CATALOG,
  addMassToPort,
  buildStaticNavGraph,
  computeNguliEncumbrance,
  createInitialFacilityWorld,
  createInitialState,
  createOfftakerContract,
  createPileStoreLandfillAdapter,
  createWorkerSoAStore,
  getLandfillZoneSpec,
  getPlayerMoveSpeed,
  getVehicleCapacityMultiplier,
  hydrateFacilityWorld,
  recordContractDelivery,
  serializeFacilityWorld,
  setMachineLevel,
  spawnWorker,
  stepWorkerLogistics,
  upgradeWorkerPpe,
  WorkerStateCode,
  WorkerStatusReason,
  WorkerVehicleTier,
  type LogisticsRoute,
  type WorkerTransferContext,
} from '../index';
import { PhysicalPileStore } from '../pileStore';
import { CENTRAL_STAGING_PILE_ID } from '../ecs/facilityWorld';

describe('Phase M1 — Post-Playtest Overhaul (M1.1–M1.4)', () => {
  it('1. Hard-rejects invalid input on all 27 stations and rescues legacy invalid stacks to staging', () => {
    const world = createInitialFacilityWorld();
    expect(STATION_CATALOG.length).toBe(27);

    // Every station's inbound port must have non-empty allowedMaterialIds
    for (const st of STATION_CATALOG) {
      const m = world.machines[st.id];
      expect(m.inbound.allowedMaterialIds?.length ?? 0).toBeGreaterThan(0);
    }

    // Attempt to deposit organic veg into plastic_washer -> must reject (0 moved)
    const washer = world.machines.plastic_washer;
    const rejected = addMassToPort(washer.inbound, 'organic_veg', 10);
    expect(rejected).toBe(0);
    expect(washer.inbound.usedKg).toBe(0);

    // Simulate legacy save that had invalid 'organic_veg' inside plastic_washer inbound
    const serialized = serializeFacilityWorld(world);
    serialized.stations.plastic_washer = {
      level: 1,
      inStacks: { organic_veg: 15 },
    };

    const hydrated = hydrateFacilityWorld(serialized);
    expect(hydrated.machines.plastic_washer.inbound.usedKg).toBe(0);
    expect(hydrated.machines.plastic_washer.inbound.stacks.organic_veg ?? 0).toBe(0);
    expect(hydrated.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer.stacks.organic_veg).toBeCloseTo(15, 3);
  });

  it('2. Excavates far ZONA 1-5 landfill zones via DepletableHeightfield fallback when >38m away', () => {
    // Player is at ZONA 1 (-460, -20); ZONA 5 (index 4) is hundreds of meters away -> no 3D chunk loaded
    const pile = new PhysicalPileStore();
    pile.populateInitialMountain(1000, undefined, -460, -20);
    const adapter = createPileStoreLandfillAdapter(pile);

    const z5 = getLandfillZoneSpec(4);
    expect(z5.zoneIdx).toBe(4);
    // Direct item query at unloaded ZONA 5 returns 0 items
    const found: number[] = [];
    expect(adapter.queryNearbyIndices(z5.anchorX, z5.anchorZ, 24, found)).toBe(0);

    const beforeHeight = pile.heightfield.getHeightAt(z5.anchorX, z5.anchorZ);
    const dug = adapter.depleteHeightfieldFallback?.(z5.anchorX, z5.anchorZ, 25) ?? 0;
    expect(dug).toBeGreaterThan(0);
    expect(pile.heightfield.getHeightAt(z5.anchorX, z5.anchorZ)).toBeLessThanOrEqual(beforeHeight);
  });

  it('3. Allows 4 workers on the same route to all load cargo without reservation monopoly', () => {
    const world = createInitialFacilityWorld();
    world.machines.plastic_washer.level = 1;
    world.machines.plastic_washer.inbound.maxKg = 200;

    const workers = createWorkerSoAStore(16);
    for (let i = 0; i < 4; i++) {
      spawnWorker(workers, {
        x: -480,
        z: 90,
        assignedRouteIdx: 0,
        vehicleTier: WorkerVehicleTier.HANDCART,
      });
    }

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_z1_washer',
        label: 'ZONA 1 -> Washer',
        source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
        destination: { kind: 'machine_in', stationId: 'plastic_washer' },
        materialFilter: [],
        priority: 1,
        minDispatchKg: 10,
        enabled: true,
      },
    ];

    const pile = new PhysicalPileStore();
    pile.populateInitialMountain(600, undefined, -460, -20);
    const nav = buildStaticNavGraph();
    const ctx: WorkerTransferContext = {
      pileStore: createPileStoreLandfillAdapter(pile),
      deltaRupiah: 0,
      deltaClearedKg: 0,
    };

    // Step 1: After a few ticks, all 4 workers must be dispatched simultaneously (no reservation monopoly!)
    for (let t = 0; t < 5; t++) {
      stepWorkerLogistics(world, workers, routes, nav, 0.1, ctx);
    }
    let activeCount = 0;
    for (let i = 0; i < 4; i++) {
      if (
        workers.state[i] === WorkerStateCode.MOVE_TO_SOURCE ||
        workers.state[i] === WorkerStateCode.LOADING ||
        workers.state[i] === WorkerStateCode.MOVE_TO_DEST
      ) {
        activeCount++;
      }
    }
    expect(activeCount).toBe(4);

    // Step 110s so all 4 workers complete haul -> relocated plastic_washer (-436, 147) inbound
    for (let t = 0; t < 1100; t++) {
      stepWorkerLogistics(world, workers, routes, nav, 0.1, ctx);
    }
    expect(world.machines.plastic_washer.inbound.usedKg).toBeGreaterThan(0);
  });

  it('4. Enforces per-worker PPE Lv.3 for ZONA 5 B3 routes and upgrades cleanly', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.hazmat_neutralizer, 1);
    const workers = createWorkerSoAStore(4);
    const z5 = getLandfillZoneSpec(4);
    const idx = spawnWorker(workers, {
      x: z5.anchorX,
      z: z5.anchorZ,
      assignedRouteIdx: 0,
      ppeLevel: 1,
    });
    expect(workers.ppeLevel[idx]).toBe(1);

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_z5_hazmat',
        label: 'ZONA 5 B3 -> Neutralizer',
        source: { kind: 'landfill_zone', zoneIdx: 4, targetItemIds: ['hazmat_battery'] },
        destination: { kind: 'machine_in', stationId: 'hazmat_neutralizer' },
        materialFilter: [],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
    ];
    const pile = new PhysicalPileStore();
    const nav = buildStaticNavGraph();
    const ctx: WorkerTransferContext = {
      pileStore: createPileStoreLandfillAdapter(pile),
      deltaRupiah: 0,
      deltaClearedKg: 0,
    };

    stepWorkerLogistics(world, workers, routes, nav, 0.2, ctx);
    expect(workers.statusReason[idx]).toBe(WorkerStatusReason.NO_HAZMAT_PPE);

    expect(upgradeWorkerPpe(workers, idx, 3)).toBe(true);
    expect(workers.ppeLevel[idx]).toBe(3);
    workers.state[idx] = WorkerStateCode.IDLE;

    stepWorkerLogistics(world, workers, routes, nav, 0.2, ctx);
    expect(workers.statusReason[idx]).not.toBe(WorkerStatusReason.NO_HAZMAT_PPE);
  });

  it('5. Scales player speed with safety_boots Lv.1-3 & new vehicles and removes truck encumbrance', () => {
    const s0 = createInitialState();
    const baseSpeed = getPlayerMoveSpeed(s0);

    const sBoot1 = { ...s0, tools: { ...s0.tools, safety_boots: 1 } };
    const sBoot3 = { ...s0, tools: { ...s0.tools, safety_boots: 3 } };
    expect(getPlayerMoveSpeed(sBoot1)).toBeGreaterThan(baseSpeed);
    expect(getPlayerMoveSpeed(sBoot3)).toBeGreaterThan(getPlayerMoveSpeed(sBoot1));

    const sBike = { ...s0, tools: { ...s0.tools, cargo_bike: 1 } };
    const sPickup = { ...s0, tools: { ...s0.tools, pickup_truck: 1 } };
    const sDump = { ...s0, tools: { ...s0.tools, mini_dump_truck: 1 } };
    expect(getVehicleCapacityMultiplier(sBike.tools)).toBe(3.5);
    expect(getVehicleCapacityMultiplier(sPickup.tools)).toBe(10);
    expect(getVehicleCapacityMultiplier(sDump.tools)).toBe(20);
    expect(getPlayerMoveSpeed(sDump)).toBeGreaterThan(getPlayerMoveSpeed(sPickup));

    const heavyCargo = { materialId: 'prod_pet_bale', kg: 25 };
    const onFootEnc = computeNguliEncumbrance(heavyCargo, s0.tools);
    const pickupEnc = computeNguliEncumbrance(heavyCargo, sPickup.tools);
    expect(onFootEnc.isHeavy).toBe(true);
    expect(onFootEnc.speedMultiplier).toBeLessThan(1);
    expect(pickupEnc.isHeavy).toBe(true);
    expect(pickupEnc.hasCart).toBe(true);
    expect(pickupEnc.speedMultiplier).toBe(1);
  });

  it('6. Syncs worker Offtaker sales to Offtaker contract progress', () => {
    const world = createInitialFacilityWorld();
    const workers = createWorkerSoAStore(4);
    const idx = spawnWorker(workers, {
      x: -502,
      z: 54,
      assignedRouteIdx: 0,
      vehicleTier: WorkerVehicleTier.MOTOR_CART,
    });
    workers.state[idx] = WorkerStateCode.UNLOADING;
    workers.actionTimerSec[idx] = 0.05;
    workers.activeRouteIdx[idx] = 0;
    workers.carryKg[idx] = 50;
    workers.carryMaterialIdx[idx] = 0; // first material in catalog

    let contract = createOfftakerContract(1);
    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_offtaker',
        label: 'Test -> Offtaker',
        source: { kind: 'staging_pile', pileId: CENTRAL_STAGING_PILE_ID },
        destination: { kind: 'offtaker', buyerId: 'pengepul_besar' },
        materialFilter: [],
        priority: 1,
        minDispatchKg: 10,
        enabled: true,
      },
    ];
    const nav = buildStaticNavGraph();
    let saleCalls = 0;
    const ctx: WorkerTransferContext = {
      deltaRupiah: 0,
      deltaClearedKg: 0,
      onOfftakerSale: (matId, kg) => {
        saleCalls++;
        contract = recordContractDelivery([contract], matId, kg).next[0] ?? contract;
      },
    };

    stepWorkerLogistics(world, workers, routes, nav, 0.2, ctx);
    expect(saleCalls).toBe(1);
    expect(ctx.deltaRupiah).toBeGreaterThan(0);
  });
});
