import { describe, expect, it } from 'vitest';
import {
  CLUSTER_KIOSK_DEFS,
  DAG_COLUMN_BY_STATION_ID,
  POS_MANDOR_BOOTH_DEF,
  STATION_CATALOG,
  getCompatibleDestPorts,
  isCompatibleDagConnection,
  isPointOnAsphaltRoad,
  wouldCreateCycle,
  type LogisticsRoute,
  type PortRef,
} from '../index';

describe('Phase M3 — Production DAG & Semi-Diegetic Mandor Hubs (M3.1–M3.3)', () => {
  it('assigns all 27 stations to valid DAG columns 2..4', () => {
    expect(Object.keys(DAG_COLUMN_BY_STATION_ID)).toHaveLength(27);
    for (const st of STATION_CATALOG) {
      const col = DAG_COLUMN_BY_STATION_ID[st.id];
      expect([2, 3, 4]).toContain(col);
    }
  });

  it('returns only recipe-compatible destination ports and rejects mismatches & self-loops', () => {
    const washerOut: PortRef = { kind: 'machine_out', stationId: 'plastic_washer' };
    const dests = getCompatibleDestPorts(washerOut);
    const destStationIds = dests
      .filter((d): d is Extract<PortRef, { kind: 'machine_in' }> => d.kind === 'machine_in')
      .map((d) => d.stationId);

    // Washer outputs clean PET/HDPE -> baler / shredder accept them; organic_shredder does not
    expect(destStationIds).toContain('hydraulic_baler');
    expect(destStationIds).toContain('plastic_shredder');
    expect(destStationIds).not.toContain('organic_shredder');
    expect(destStationIds).not.toContain('plastic_washer'); // no self-loop

    expect(
      isCompatibleDagConnection(washerOut, { kind: 'machine_in', stationId: 'plastic_washer' }),
    ).toBe(false);
    expect(
      isCompatibleDagConnection(washerOut, { kind: 'machine_in', stationId: 'organic_shredder' }),
    ).toBe(false);
  });

  it('prevents cycles in the Directed Acyclic Graph', () => {
    const r1: LogisticsRoute = {
      routeId: 'r1',
      label: 'A->B',
      source: { kind: 'machine_out', stationId: 'plastic_washer' },
      destination: { kind: 'machine_in', stationId: 'hydraulic_baler' },
      materialFilter: [],
      priority: 1,
      minDispatchKg: 10,
      enabled: true,
    };
    const r2: LogisticsRoute = {
      routeId: 'r2',
      label: 'B->C',
      source: { kind: 'machine_out', stationId: 'hydraulic_baler' },
      destination: { kind: 'machine_in', stationId: 'plastic_shredder' },
      materialFilter: [],
      priority: 1,
      minDispatchKg: 10,
      enabled: true,
    };

    const routes = [r1, r2];
    const backSrc: PortRef = { kind: 'machine_out', stationId: 'plastic_shredder' };
    const backDst: PortRef = { kind: 'machine_in', stationId: 'plastic_washer' };

    expect(wouldCreateCycle(routes, backSrc, backDst)).toBe(true);
    expect(isCompatibleDagConnection(backSrc, backDst, routes)).toBe(false);
  });

  it('places Pos Mandor Booth & 6 Cluster Kiosks clear of asphalt roads and stations', () => {
    expect(isPointOnAsphaltRoad(POS_MANDOR_BOOTH_DEF.x, POS_MANDOR_BOOTH_DEF.z)).toBe(false);
    for (const st of STATION_CATALOG) {
      expect(Math.hypot(POS_MANDOR_BOOTH_DEF.x - st.x, POS_MANDOR_BOOTH_DEF.z - st.z)).toBeGreaterThanOrEqual(6);
    }

    expect(CLUSTER_KIOSK_DEFS).toHaveLength(6);
    for (const k of CLUSTER_KIOSK_DEFS) {
      expect(isPointOnAsphaltRoad(k.x, k.z)).toBe(false);
      for (const st of STATION_CATALOG) {
        expect(Math.hypot(k.x - st.x, k.z - st.z)).toBeGreaterThanOrEqual(6);
      }
    }
  });
});
