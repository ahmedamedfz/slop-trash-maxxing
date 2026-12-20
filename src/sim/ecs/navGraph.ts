import { STATION_CLUSTERS, type StationClusterId } from '../config/stationCatalog';
import { ROAD_POLYLINES } from '../worldLayout';

export interface NavNode {
  id: string;
  x: number;
  z: number;
  kind: 'road' | 'cluster' | 'offtaker' | 'warung' | 'staging' | 'landfill';
}

export interface StaticRoadNavGraph {
  nodeCount: number;
  nodes: readonly NavNode[];
  /** Packed coordinates for cache-friendly hot-loop lookups. */
  nodeX: Float32Array;
  nodeZ: Float32Array;
  /** Row-major N×N Floyd-Warshall next-hop index (-1 if unreachable). */
  nextHop: Int16Array;
  /** Row-major N×N shortest-path Euclidean distance matrix. */
  dist: Float32Array;
  /** Fast lookup from named landmark ID -> node index. */
  nodeIndexById: Readonly<Record<string, number>>;
}

export const LANDMARK_NODE_IDS = {
  offtaker: 'landmark:offtaker',
  warung: 'landmark:warung',
  staging: 'landmark:staging_yard_central',
  landfillZona1: 'landmark:landfill_zona1',
  clusterOrganic: 'cluster:organic_biofuel',
  clusterPlastic: 'cluster:plastic_upcycling',
  clusterPaper: 'cluster:paper_textile',
  clusterMetal: 'cluster:metal_glass',
  clusterHazmat: 'cluster:hazmat_ewaste',
} as const;

const MERGE_DIST_SQ = 1.5 * 1.5;

function findExistingRoadNode(nodes: readonly NavNode[], x: number, z: number): number {
  for (let i = 0; i < nodes.length; i++) {
    const dx = nodes[i].x - x;
    const dz = nodes[i].z - z;
    if (dx * dx + dz * dz <= MERGE_DIST_SQ) {
      return i;
    }
  }
  return -1;
}

function findNearestIndexInList(nodes: readonly NavNode[], x: number, z: number, roadOnly: boolean): number {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    if (roadOnly && nodes[i].kind !== 'road') continue;
    const dx = nodes[i].x - x;
    const dz = nodes[i].z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Builds the static road navigation graph from `ROAD_POLYLINES` plus connectors for
 * all 5 industrial clusters, Pengepul/Offtaker Gate, Warung Kopi, Central Staging Yard,
 * and ZONA 1 front toe. Precomputes All-Pairs Shortest Paths once via Floyd-Warshall
 * so runtime `getNextWaypoint()` is strictly O(1) with zero heap allocations.
 */
export function buildStaticNavGraph(): StaticRoadNavGraph {
  const nodes: NavNode[] = [];
  const edges: Array<[number, number]> = [];

  // 1. Extract road vertices and merge shared intersections
  for (let r = 0; r < ROAD_POLYLINES.length; r++) {
    const road = ROAD_POLYLINES[r];
    let prevIdx = -1;
    for (let p = 0; p < road.pts.length; p++) {
      const [px, pz] = road.pts[p];
      let idx = findExistingRoadNode(nodes, px, pz);
      if (idx === -1) {
        idx = nodes.length;
        nodes.push({
          id: `road:${road.id}:${p}`,
          x: px,
          z: pz,
          kind: 'road',
        });
      }
      if (prevIdx !== -1 && prevIdx !== idx) {
        edges.push([prevIdx, idx]);
      }
      prevIdx = idx;
    }
  }

  // Helper to attach a landmark node to its nearest road node
  const addLandmark = (id: string, x: number, z: number, kind: NavNode['kind']): number => {
    const nearestRoad = findNearestIndexInList(nodes, x, z, true);
    const idx = nodes.length;
    nodes.push({ id, x, z, kind });
    edges.push([idx, nearestRoad]);
    return idx;
  };

  // 2. Attach key landmarks & all 6 compound clusters
  addLandmark(LANDMARK_NODE_IDS.offtaker, -502, 54, 'offtaker');
  addLandmark(LANDMARK_NODE_IDS.warung, -514, 22, 'warung');
  addLandmark(LANDMARK_NODE_IDS.staging, -414, 314, 'staging');
  addLandmark(LANDMARK_NODE_IDS.landfillZona1, -446, -44, 'landfill');
  // J1: Attach ZONA 2-5 excavation front-toe nodes
  addLandmark('landmark:landfill_zona_2', -230, 128, 'landfill');
  addLandmark('landmark:landfill_zona_3', 52, -110, 'landfill');
  addLandmark('landmark:landfill_zona_4', 135, 195, 'landfill');
  addLandmark('landmark:landfill_zona_5', 435, -75, 'landfill');

  const clusterIds: readonly StationClusterId[] = [
    'organic_biofuel',
    'plastic_upcycling',
    'paper_textile',
    'metal_glass',
    'hazmat_ewaste',
    'green_tech_lab',
  ];
  for (let i = 0; i < clusterIds.length; i++) {
    const cid = clusterIds[i];
    const cluster = STATION_CLUSTERS[cid];
    addLandmark(`cluster:${cid}`, cluster.centerX, cluster.centerZ, 'cluster');
  }

  // 3. Pack coordinates & run Floyd-Warshall
  const n = nodes.length;
  const nodeX = new Float32Array(n);
  const nodeZ = new Float32Array(n);
  const dist = new Float32Array(n * n);
  const nextHop = new Int16Array(n * n);
  const nodeIndexById: Record<string, number> = {};

  dist.fill(Infinity);
  nextHop.fill(-1);

  for (let i = 0; i < n; i++) {
    nodeX[i] = nodes[i].x;
    nodeZ[i] = nodes[i].z;
    nodeIndexById[nodes[i].id] = i;
    dist[i * n + i] = 0;
    nextHop[i * n + i] = i;
  }

  for (let e = 0; e < edges.length; e++) {
    const [a, b] = edges[e];
    const w = Math.hypot(nodeX[a] - nodeX[b], nodeZ[a] - nodeZ[b]);
    const ab = a * n + b;
    const ba = b * n + a;
    if (w < dist[ab]) {
      dist[ab] = w;
      nextHop[ab] = b;
    }
    if (w < dist[ba]) {
      dist[ba] = w;
      nextHop[ba] = a;
    }
  }

  for (let k = 0; k < n; k++) {
    const kRow = k * n;
    for (let i = 0; i < n; i++) {
      const iRow = i * n;
      const dik = dist[iRow + k];
      if (!Number.isFinite(dik)) continue;
      for (let j = 0; j < n; j++) {
        const throughK = dik + dist[kRow + j];
        if (throughK < dist[iRow + j]) {
          dist[iRow + j] = throughK;
          nextHop[iRow + j] = nextHop[iRow + k];
        }
      }
    }
  }

  return {
    nodeCount: n,
    nodes,
    nodeX,
    nodeZ,
    nextHop,
    dist,
    nodeIndexById,
  };
}

/** Finds nearest nav node index for any world XZ coordinate (zero allocation). */
export function findNearestNavNode(graph: StaticRoadNavGraph, x: number, z: number): number {
  let bestIdx = 0;
  let bestDistSq = Infinity;
  const xs = graph.nodeX;
  const zs = graph.nodeZ;
  for (let i = 0; i < graph.nodeCount; i++) {
    const dx = xs[i] - x;
    const dz = zs[i] - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** O(1) lookup for the next node index on the shortest path from `curNode` to `destNode`. */
export function getNextWaypoint(
  graph: StaticRoadNavGraph,
  curNode: number,
  destNode: number,
): number {
  const n = graph.nodeCount;
  if (curNode < 0 || curNode >= n || destNode < 0 || destNode >= n) return -1;
  return graph.nextHop[curNode * n + destNode];
}

/** Helper to look up a precomputed landmark node index. */
export function getClusterNavNode(
  graph: StaticRoadNavGraph,
  clusterId: StationClusterId,
): number {
  return graph.nodeIndexById[`cluster:${clusterId}`] ?? 0;
}
