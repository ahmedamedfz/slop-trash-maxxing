import { describe, expect, it } from 'vitest';
import {
  LANDFILL_ZONE_EXCAVATION_SPECS,
  WASTE_BY_ID,
  WorkerStateCode,
  WorkerVehicleTier,
  buildStaticNavGraph,
  createInitialFacilityWorld,
  createWorkerSoAStore,
  dispatchIdleWorkers,
  getLandfillZoneSpec,
  resolvePortAnchor,
  resolvePortNavNode,
  setMachineLevel,
  spawnWorker,
  type LogisticsRoute,
} from '../index';

describe('Phase J — 5-Zone Excavation Strata & NavGraph Connectivity (J1)', () => {
  it('registers all 5 landfill zones (ZONA 1–5) with connected NavGraph nodes and valid WASTE_CATALOG items', () => {
    const nav = buildStaticNavGraph();
    expect(LANDFILL_ZONE_EXCAVATION_SPECS).toHaveLength(5);

    for (let z = 0; z < 5; z++) {
      const spec = getLandfillZoneSpec(z);
      expect(spec.zoneIdx).toBe(z);

      const nodeIdx = resolvePortNavNode(nav, {
        kind: 'landfill_zone',
        zoneIdx: z,
        targetItemIds: spec.targetItemIds,
      });
      expect(nodeIdx).toBeGreaterThanOrEqual(0);
      expect(nav.nodeX[nodeIdx]).toBeCloseTo(spec.anchorX, 1);
      expect(nav.nodeZ[nodeIdx]).toBeCloseTo(spec.anchorZ, 1);

      for (const itemId of spec.targetItemIds) {
        expect(WASTE_BY_ID[itemId], `Unknown item ${itemId} in zone ${z}`).toBeDefined();
      }
    }
  });

  it('resolves distinct excavation anchors for ZONA 1 through ZONA 5', () => {
    const world = createInitialFacilityWorld();
    const seen = new Set<string>();
    for (let z = 0; z < 5; z++) {
      const a = resolvePortAnchor(world, {
        kind: 'landfill_zone',
        zoneIdx: z,
        targetItemIds: [],
      });
      seen.add(`${a.x},${a.z}`);
    }
    expect(seen.size).toBe(5);
  });

  it('triggers HAZMAT_REFUSAL when worker without Worker PPE is assigned to ZONA 5 deep B3', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.bioleaching_lab, 1);
    const nav = buildStaticNavGraph();
    const store = createWorkerSoAStore(4);
    const wIdx = spawnWorker(store, { vehicleTier: WorkerVehicleTier.HANDCART, x: 0, z: 0 });

    const z5 = getLandfillZoneSpec(4);
    const routes: LogisticsRoute[] = [
      {
        routeId: 'z5_b3',
        label: 'ZONA 5 -> Bioleaching',
        source: { kind: 'landfill_zone', zoneIdx: 4, targetItemIds: z5.targetItemIds },
        destination: { kind: 'machine_in', stationId: 'bioleaching_lab' },
        materialFilter: ['hazmat_ewaste'],
        priority: 1,
        minDispatchKg: 5,
        enabled: true,
      },
    ];

    dispatchIdleWorkers(world, store, routes, nav, undefined, { workerPpeUnlocked: false });
    expect(store.state[wIdx]).toBe(WorkerStateCode.HAZMAT_REFUSAL);
  });
});
