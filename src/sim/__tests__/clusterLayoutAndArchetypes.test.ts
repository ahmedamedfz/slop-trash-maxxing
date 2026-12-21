import { describe, expect, it } from 'vitest';
import {
  LANDMARK_NODE_IDS,
  OJEK_PANGKALAN_STOPS,
  STATION_CATALOG,
  STATION_CLUSTERS,
  buildStaticNavGraph,
  getNextWaypoint,
  getStationPortWorldPos,
  isPointOnAsphaltRoad,
  type StationArchetype,
  type StationClusterId,
} from '../index';

describe('Phase M2 — 6-Cluster Dual-Facing Layout & 7 Station Archetypes (M2.1–M2.3)', () => {
  it('assigns all 27 stations across 7 distinct archetypes and 6 clusters', () => {
    expect(STATION_CATALOG).toHaveLength(27);
    const usedArchetypes = new Set<StationArchetype>();
    const countsByCluster: Record<StationClusterId, number> = {
      organic_biofuel: 0,
      plastic_upcycling: 0,
      paper_textile: 0,
      metal_glass: 0,
      hazmat_ewaste: 0,
      green_tech_lab: 0,
    };

    for (const st of STATION_CATALOG) {
      usedArchetypes.add(st.archetype);
      countsByCluster[st.clusterId] += 1;
    }

    expect(usedArchetypes.size).toBe(7);
    expect(countsByCluster).toEqual({
      organic_biofuel: 7,
      plastic_upcycling: 6,
      paper_textile: 3,
      metal_glass: 3,
      hazmat_ewaste: 3,
      green_tech_lab: 5,
    });
  });

  it('maintains >= 14m spacing between all 27 stations with zero I/O pad collisions', () => {
    for (let i = 0; i < STATION_CATALOG.length; i++) {
      const a = STATION_CATALOG[i];
      const aIn = getStationPortWorldPos(a.id, 'in');
      const aOut = getStationPortWorldPos(a.id, 'out');

      // Station buildings must not sit on paved asphalt haul roads
      expect(isPointOnAsphaltRoad(a.x, a.z)).toBe(false);

      for (let j = i + 1; j < STATION_CATALOG.length; j++) {
        const b = STATION_CATALOG[j];
        const centerDist = Math.hypot(a.x - b.x, a.z - b.z);
        expect(centerDist).toBeGreaterThanOrEqual(14.0);

        const bIn = getStationPortWorldPos(b.id, 'in');
        const bOut = getStationPortWorldPos(b.id, 'out');
        expect(Math.hypot(aIn.x - bIn.x, aIn.z - bIn.z)).toBeGreaterThanOrEqual(4.0);
        expect(Math.hypot(aOut.x - bOut.x, aOut.z - bOut.z)).toBeGreaterThanOrEqual(4.0);
        expect(Math.hypot(aIn.x - b.x, aIn.z - b.z)).toBeGreaterThanOrEqual(4.0);
        expect(Math.hypot(aOut.x - b.x, aOut.z - b.z)).toBeGreaterThanOrEqual(4.0);
      }
    }
  });

  it('connects all 6 relocated clusters in StaticRoadNavGraph and updates Ojek C6 stop', () => {
    const graph = buildStaticNavGraph();
    const startNode = graph.nodeIndexById[LANDMARK_NODE_IDS.landfillZona1];
    expect(startNode).toBeDefined();

    for (const cid of Object.keys(STATION_CLUSTERS) as StationClusterId[]) {
      const nodeIdx = graph.nodeIndexById[`cluster:${cid}`];
      expect(nodeIdx).toBeDefined();
      const next = getNextWaypoint(graph, startNode, nodeIdx);
      expect(next).toBeGreaterThanOrEqual(0);
    }

    const ojekC6 = OJEK_PANGKALAN_STOPS.find((s) => s.id === 'ojek_klaster6');
    expect(ojekC6).toEqual(
      expect.objectContaining({
        x: -348,
        z: 304,
      }),
    );
  });
});
