import { MATERIAL_LIST } from '../config/materialCatalog';
import { RECIPES_BY_STATION_ID } from '../config/recipeCatalog';
import { STATION_CATALOG, type StationClusterId, type StationId } from '../config/stationCatalog';
import { CENTRAL_STAGING_PILE_ID } from './facilityWorld';
import { stationAcceptsMaterial } from './logisticsSystem';
import type { LogisticsRoute, PortRef } from './types';

export const POS_MANDOR_BOOTH_DEF = {
  id: 'pos_mandor_booth',
  x: -468,
  z: 66,
  yaw: -Math.PI / 2,
  radius: 3.8,
} as const;

export interface ClusterKioskDef {
  id: string;
  clusterId: StationClusterId;
  x: number;
  z: number;
  yaw: number;
  radius: number;
}

export const CLUSTER_KIOSK_DEFS: readonly ClusterKioskDef[] = [
  { id: 'cluster_kiosk_organic_biofuel', clusterId: 'organic_biofuel', x: -435, z: 72, yaw: Math.PI, radius: 3.0 },
  { id: 'cluster_kiosk_plastic_upcycling', clusterId: 'plastic_upcycling', x: -425, z: 138, yaw: Math.PI, radius: 3.0 },
  { id: 'cluster_kiosk_paper_textile', clusterId: 'paper_textile', x: -415, z: 191, yaw: Math.PI, radius: 3.0 },
  { id: 'cluster_kiosk_metal_glass', clusterId: 'metal_glass', x: -400, z: 229, yaw: Math.PI, radius: 3.0 },
  { id: 'cluster_kiosk_hazmat_ewaste', clusterId: 'hazmat_ewaste', x: -365, z: 259, yaw: Math.PI, radius: 3.0 },
  { id: 'cluster_kiosk_green_tech_lab', clusterId: 'green_tech_lab', x: -344, z: 286, yaw: -Math.PI / 2, radius: 3.0 },
] as const;

/** Fixed 5-column DAG layout: Col 2 = Pra-Olah, Col 3 = Pemrosesan, Col 4 = Nilai Puncak. */
export const DAG_COLUMN_BY_STATION_ID: Readonly<Record<StationId, 2 | 3 | 4>> = {
  // Col 2: Stage 1 (Pra-Olah)
  organic_shredder: 2,
  rotary_composter: 2,
  bsf_biopond: 2,
  biomass_briquette_press: 2,
  plastic_washer: 2,
  textile_washer: 2,
  paper_pulper: 2,
  heavy_crusher: 2,
  glass_sterilizer: 2,
  hazmat_neutralizer: 2,
  rotary_incinerator: 2,
  nir_optical_table: 2,
  // Col 3: Stage 2 (Pemrosesan)
  hydraulic_baler: 3,
  plastic_shredder: 3,
  bsf_processor: 3,
  thrift_repair: 3,
  rdf_thermal_press: 3,
  styrofoam_densifier: 3,
  catalytic_pyrolysis: 3,
  htc_biochar_reactor: 3,
  // Col 4: Stage 3 & Green Tech Lab (Nilai Puncak)
  anaerobic_biodigester: 4,
  biofuel_reactor: 4,
  plastic_extruder: 4,
  induction_smelter: 4,
  ewaste_extractor: 4,
  petase_bioreactor: 4,
  bioleaching_lab: 4,
};

function portNodeKey(ref: PortRef): string {
  switch (ref.kind) {
    case 'landfill_zone':
      return `landfill:${ref.zoneIdx}`;
    case 'machine_in':
    case 'machine_out':
      return `station:${ref.stationId}`;
    case 'staging_pile':
      return `staging:${ref.pileId}`;
    case 'offtaker':
      return `offtaker:${ref.buyerId}`;
  }
}

export function getSourceProducedMaterials(source: PortRef): string[] {
  if (source.kind === 'landfill_zone') {
    return [...source.targetItemIds];
  }
  if (source.kind === 'machine_out') {
    const recipes = RECIPES_BY_STATION_ID[source.stationId] ?? [];
    const set = new Set<string>();
    for (let i = 0; i < recipes.length; i++) {
      const r = recipes[i];
      for (let j = 0; j < r.outputs.length; j++) {
        set.add(r.outputs[j].materialId);
      }
    }
    return Array.from(set);
  }
  if (source.kind === 'staging_pile') {
    return MATERIAL_LIST.map((m) => m.id);
  }
  return [];
}

/** Checks whether adding edge `source -> dest` would introduce a cycle in the production DAG. */
export function wouldCreateCycle(
  routes: readonly LogisticsRoute[],
  source: PortRef,
  dest: PortRef,
): boolean {
  const srcKey = portNodeKey(source);
  const dstKey = portNodeKey(dest);
  if (srcKey === dstKey) return true;

  // Build adjacency list from active routes and BFS from dstKey to see if srcKey is reachable
  const adj = new Map<string, string[]>();
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    if (!r.enabled) continue;
    const u = portNodeKey(r.source);
    const v = portNodeKey(r.destination);
    let list = adj.get(u);
    if (!list) {
      list = [];
      adj.set(u, list);
    }
    list.push(v);
  }

  const visited = new Set<string>([dstKey]);
  const queue: string[] = [dstKey];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === srcKey) return true;
    const neighbors = adj.get(cur);
    if (!neighbors) continue;
    for (let i = 0; i < neighbors.length; i++) {
      const nxt = neighbors[i];
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  return false;
}

export function isCompatibleDagConnection(
  source: PortRef,
  dest: PortRef,
  routes: readonly LogisticsRoute[] = [],
): boolean {
  if (source.kind === 'machine_in' || source.kind === 'offtaker') return false;
  if (dest.kind === 'landfill_zone' || dest.kind === 'machine_out') return false;

  if (source.kind === 'machine_out' && dest.kind === 'machine_in') {
    if (source.stationId === dest.stationId) return false;
  }
  if (source.kind === 'staging_pile' && dest.kind === 'staging_pile') return false;

  if (wouldCreateCycle(routes, source, dest)) return false;

  if (dest.kind === 'staging_pile' || dest.kind === 'offtaker') {
    return true;
  }

  // dest.kind === 'machine_in'
  const produced = getSourceProducedMaterials(source);
  for (let i = 0; i < produced.length; i++) {
    if (stationAcceptsMaterial(dest.stationId, produced[i])) {
      return true;
    }
  }
  return false;
}

export function getCompatibleDestPorts(
  source: PortRef,
  routes: readonly LogisticsRoute[] = [],
): PortRef[] {
  const result: PortRef[] = [];
  for (let i = 0; i < STATION_CATALOG.length; i++) {
    const dest: PortRef = { kind: 'machine_in', stationId: STATION_CATALOG[i].id };
    if (isCompatibleDagConnection(source, dest, routes)) {
      result.push(dest);
    }
  }
  const stagingDest: PortRef = { kind: 'staging_pile', pileId: CENTRAL_STAGING_PILE_ID };
  if (isCompatibleDagConnection(source, stagingDest, routes)) {
    result.push(stagingDest);
  }
  const offtakerDest: PortRef = { kind: 'offtaker', buyerId: 'pengepul_besar' };
  if (isCompatibleDagConnection(source, offtakerDest, routes)) {
    result.push(offtakerDest);
  }
  return result;
}
