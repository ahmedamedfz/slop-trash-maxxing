import { describe, expect, it } from 'vitest';
import {
  CENTRAL_STAGING_PILE_ID,
  addMassToPort,
  createInitialFacilityWorld,
  setMachineLevel,
} from '../ecs/facilityWorld';
import {
  addRoute,
  dispatchIdleWorkers,
  type LandfillPileAdapter,
} from '../ecs/logisticsSystem';
import { stepMachines } from '../ecs/machineSystem';
import {
  LANDMARK_NODE_IDS,
  buildStaticNavGraph,
  getNextWaypoint,
} from '../ecs/navGraph';
import {
  WorkerStateCode,
  WorkerVehicleTier,
  type LogisticsRoute,
} from '../ecs/types';
import {
  createWorkerSoAStore,
  hydrateLogisticsState,
  serializeLogisticsState,
  spawnWorker,
  stepWorkerLogistics,
  upgradeWorkerVehicle,
  type WorkerTransferContext,
} from '../ecs/workerSystem';

describe('Phase C: Static Road NavGraph & Worker SoA Logistics (C1-C4)', () => {
  it('builds a connected Floyd-Warshall Static Road NavGraph across all landmarks & 5 clusters', () => {
    const graph = buildStaticNavGraph();
    expect(graph.nodeCount).toBeGreaterThan(20);

    const requiredLandmarks = Object.values(LANDMARK_NODE_IDS);
    for (const srcId of requiredLandmarks) {
      const src = graph.nodeIndexById[srcId];
      expect(src, `Missing nav node ${srcId}`).toBeDefined();
      for (const dstId of requiredLandmarks) {
        const dst = graph.nodeIndexById[dstId];
        expect(Number.isFinite(graph.dist[src * graph.nodeCount + dst])).toBe(true);
        const hop = getNextWaypoint(graph, src, dst);
        expect(hop).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('prevents thundering herd with atomic reservedOutKg / reservedInKg reservations', () => {
    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);
    setMachineLevel(world.machines.hydraulic_baler, 1);

    // Put only 10 kg in washer outbound
    addMassToPort(world.machines.plastic_washer.outbound, 'mat_pet_washed', 10);

    const routes: LogisticsRoute[] = [];
    addRoute(routes, {
      routeId: 'r_wash_to_baler',
      label: 'Wash -> Baler',
      source: { kind: 'machine_out', stationId: 'plastic_washer' },
      destination: { kind: 'machine_in', stationId: 'hydraulic_baler' },
      materialFilter: ['mat_pet_washed'],
      priority: 1,
      minDispatchKg: 5,
      enabled: true,
    });

    const workers = createWorkerSoAStore(8);
    spawnWorker(workers, { vehicleTier: WorkerVehicleTier.HANDCART, assignedRouteIdx: 0 });
    spawnWorker(workers, { vehicleTier: WorkerVehicleTier.HANDCART, assignedRouteIdx: 0 });
    spawnWorker(workers, { vehicleTier: WorkerVehicleTier.HANDCART, assignedRouteIdx: 0 });

    const dispatched = dispatchIdleWorkers(world, workers, routes, navGraph);
    expect(dispatched).toBe(1);
    expect(world.machines.plastic_washer.outbound.reservedOutKg).toBeCloseTo(10, 5);
    expect(world.machines.hydraulic_baler.inbound.reservedInKg).toBeCloseTo(10, 5);
    expect(workers.state[0]).toBe(WorkerStateCode.MOVE_TO_SOURCE);
    expect(workers.state[1]).toBe(WorkerStateCode.IDLE);
    expect(workers.state[2]).toBe(WorkerStateCode.IDLE);
  });

  it('reroutes excess cargo to staging_yard_central when destination fills mid-transit', () => {
    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);
    setMachineLevel(world.machines.hydraulic_baler, 1);

    addMassToPort(world.machines.plastic_washer.outbound, 'mat_pet_washed', 25);

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_wash_to_baler',
        label: 'Wash -> Baler',
        source: { kind: 'machine_out', stationId: 'plastic_washer' },
        destination: { kind: 'machine_in', stationId: 'hydraulic_baler' },
        materialFilter: ['mat_pet_washed'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
    ];

    const workers = createWorkerSoAStore(4);
    const w0 = spawnWorker(workers, {
      vehicleTier: WorkerVehicleTier.HANDCART,
      x: world.machines.plastic_washer.outbound.anchorX,
      z: world.machines.plastic_washer.outbound.anchorZ,
      assignedRouteIdx: 0,
    });

    const ctx: WorkerTransferContext = { deltaRupiah: 0, deltaClearedKg: 0 };

    // Dispatch & advance just until loading completes (worker enters MOVE_TO_DEST mid-transit)
    dispatchIdleWorkers(world, workers, routes, navGraph);
    for (let t = 0; t < 40; t++) {
      stepWorkerLogistics(world, workers, routes, navGraph, 0.25, ctx);
      if (workers.state[w0] === WorkerStateCode.MOVE_TO_DEST) break;
    }
    expect(workers.carryKg[w0]).toBeCloseTo(25, 5);
    expect(workers.state[w0]).toBe(WorkerStateCode.MOVE_TO_DEST);

    // Player fills baler completely mid-transit!
    addMassToPort(
      world.machines.hydraulic_baler.inbound,
      'mat_pet_washed',
      world.machines.hydraulic_baler.inbound.maxKg - world.machines.hydraulic_baler.inbound.usedKg,
    );

    // Run until worker finishes rerouting and drops cargo at staging_yard_central
    for (let t = 0; t < 400; t++) {
      stepWorkerLogistics(world, workers, routes, navGraph, 0.25, ctx);
      if (workers.state[w0] === WorkerStateCode.IDLE && workers.carryKg[w0] === 0) break;
    }

    expect(workers.state[w0]).toBe(WorkerStateCode.IDLE);
    expect(workers.carryKg[w0]).toBeCloseTo(0, 5);
    expect(
      world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer.stacks.mat_pet_washed,
    ).toBeCloseTo(25, 5);
    expect(world.machines.hydraulic_baler.inbound.reservedInKg).toBeCloseTo(0, 5);
  });

  it('physically removes landfill items via LandfillPileAdapter on landfill_zone routes', () => {
    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);

    const mockItems = Array.from({ length: 10 }, (_, idx) => ({
      id: idx,
      itemId: 'plastic_pet_dirty',
      kg: 5,
      removed: false,
    }));
    const adapter: LandfillPileAdapter = {
      queryNearbyIndices: (_x, _z, _r, out) => {
        out.length = 0;
        for (const it of mockItems) {
          if (!it.removed) out.push(it.id);
        }
        return out.length;
      },
      getItemId: (idx) => mockItems[idx].itemId,
      removeItem: (idx) => {
        if (mockItems[idx].removed) return null;
        mockItems[idx].removed = true;
        return { itemId: mockItems[idx].itemId, kg: mockItems[idx].kg };
      },
    };

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r_landfill_wash',
        label: 'ZONA1 -> Washer',
        source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
        destination: { kind: 'machine_in', stationId: 'plastic_washer' },
        materialFilter: ['plastic_pet_dirty'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
    ];

    const workers = createWorkerSoAStore(2);
    spawnWorker(workers, {
      vehicleTier: WorkerVehicleTier.FOOT, // 15 kg
      x: -446,
      z: -44,
      assignedRouteIdx: 0,
    });

    const ctx: WorkerTransferContext = {
      pileStore: adapter,
      deltaRupiah: 0,
      deltaClearedKg: 0,
    };

    for (let t = 0; t < 600; t++) {
      stepWorkerLogistics(world, workers, routes, navGraph, 0.25, ctx);
      if (world.machines.plastic_washer.inbound.usedKg >= 15) break;
    }

    const removedCount = mockItems.filter((m) => m.removed).length;
    expect(removedCount).toBe(3); // 3 * 5 kg = 15 kg FOOT capacity
    expect(ctx.deltaClearedKg).toBeCloseTo(15, 5);
    expect(world.machines.plastic_washer.inbound.stacks.plastic_pet_dirty).toBeCloseTo(15, 5);
  });

  it('runs 10 workers across 4 parallel routes for 300s with zero deadlocks & positive revenue', () => {
    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 2);
    setMachineLevel(world.machines.hydraulic_baler, 2);
    setMachineLevel(world.machines.plastic_shredder, 2);
    setMachineLevel(world.machines.plastic_extruder, 2);

    const routes: LogisticsRoute[] = [
      {
        routeId: 'r1',
        label: 'Landfill -> Washer',
        source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
        destination: { kind: 'machine_in', stationId: 'plastic_washer' },
        materialFilter: ['plastic_pet_dirty'],
        priority: 2,
        minDispatchKg: 5,
        enabled: true,
      },
      {
        routeId: 'r2',
        label: 'Washer -> Baler',
        source: { kind: 'machine_out', stationId: 'plastic_washer' },
        destination: { kind: 'machine_in', stationId: 'hydraulic_baler' },
        materialFilter: ['mat_pet_washed'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
      {
        routeId: 'r3',
        label: 'Baler -> Shredder',
        source: { kind: 'machine_out', stationId: 'hydraulic_baler' },
        destination: { kind: 'machine_in', stationId: 'plastic_shredder' },
        materialFilter: ['mat_pet_bale'],
        priority: 1,
        minDispatchKg: 10,
        enabled: true,
      },
      {
        routeId: 'r4',
        label: 'Shredder -> Offtaker',
        source: { kind: 'machine_out', stationId: 'plastic_shredder' },
        destination: { kind: 'offtaker', buyerId: 'pabrik_offtaker' },
        materialFilter: ['mat_pet_flakes'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
    ];

    const workers = createWorkerSoAStore(16);
    for (let i = 0; i < 10; i++) {
      const assigned = i < 8 ? i % 4 : -1; // 8 dedicated + 2 flexible pool
      const idx = spawnWorker(workers, {
        vehicleTier: WorkerVehicleTier.HANDCART,
        x: -484,
        z: 144,
        assignedRouteIdx: assigned,
      });
      if (i >= 8) upgradeWorkerVehicle(workers, idx, WorkerVehicleTier.MOTOR_CART);
    }

    const ctx: WorkerTransferContext = { deltaRupiah: 0, deltaClearedKg: 0 };
    const dt = 0.25;
    const steps = 300 / dt; // 1200 ticks = 300 simulated seconds

    for (let s = 0; s < steps; s++) {
      stepWorkerLogistics(world, workers, routes, navGraph, dt, ctx);
      stepMachines(world, dt);
    }

    expect(ctx.deltaClearedKg).toBeGreaterThan(0);
    expect(ctx.deltaRupiah).toBeGreaterThan(0);

    // Assert zero negative buffers or reservations
    for (const m of Object.values(world.machines)) {
      expect(m.inbound.usedKg).toBeGreaterThanOrEqual(0);
      expect(m.outbound.usedKg).toBeGreaterThanOrEqual(0);
      expect(m.inbound.reservedInKg).toBeGreaterThanOrEqual(0);
      expect(m.outbound.reservedOutKg).toBeGreaterThanOrEqual(0);
    }

    // Round-trip serialization check
    const hydrated = hydrateLogisticsState(serializeLogisticsState(workers, routes), 32);
    expect(hydrated.workers.count).toBe(10);
    expect(hydrated.routes.length).toBe(4);
  });

  it('benchmarks 200 workers across 1,000 ticks under 0.5 ms/tick average', () => {
    const navGraph = buildStaticNavGraph();
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 5);
    setMachineLevel(world.machines.hydraulic_baler, 5);

    const routes: LogisticsRoute[] = [
      {
        routeId: 'bench_r1',
        label: 'Landfill -> Washer',
        source: { kind: 'landfill_zone', zoneIdx: 0, targetItemIds: ['plastic_pet_dirty'] },
        destination: { kind: 'machine_in', stationId: 'plastic_washer' },
        materialFilter: ['plastic_pet_dirty'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
      {
        routeId: 'bench_r2',
        label: 'Washer -> Offtaker',
        source: { kind: 'machine_out', stationId: 'plastic_washer' },
        destination: { kind: 'offtaker', buyerId: 'pengepul_besar' },
        materialFilter: ['mat_pet_washed'],
        priority: 2,
        minDispatchKg: 5,
        enabled: true,
      },
    ];

    const workers = createWorkerSoAStore(256);
    for (let i = 0; i < 200; i++) {
      spawnWorker(workers, {
        vehicleTier: (i % 4) as WorkerVehicleTier,
        x: -480 + (i % 10) * 2,
        z: 100 + Math.floor(i / 10) * 2,
        assignedRouteIdx: i % 2,
      });
    }

    const ctx: WorkerTransferContext = { deltaRupiah: 0, deltaClearedKg: 0 };
    const start = performance.now();
    for (let t = 0; t < 1000; t++) {
      stepWorkerLogistics(world, workers, routes, navGraph, 0.05, ctx);
    }
    const elapsedMs = performance.now() - start;
    const avgMsPerTick = elapsedMs / 1000;

    expect(avgMsPerTick).toBeLessThan(0.5);
  });
});
