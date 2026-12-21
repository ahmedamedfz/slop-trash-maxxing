import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  Hammer,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatRupiah } from '../i18n';
import { MATERIAL_BY_ID } from '../sim/config/materialCatalog';
import {
  STATION_BY_ID,
  STATION_CATALOG,
  STATION_CLUSTERS,
  type StationClusterId,
  type StationId,
} from '../sim/config/stationCatalog';
import { CENTRAL_STAGING_PILE_ID } from '../sim/ecs/facilityWorld';
import { LANDFILL_ZONE_EXCAVATION_SPECS } from '../sim/ecs/logisticsSystem';
import {
  DAG_COLUMN_BY_STATION_ID,
  isCompatibleDagConnection,
} from '../sim/ecs/productionDag';
import type {
  FacilityEcsWorld,
  LogisticsRoute,
  PortRef,
  WorkerSoAStore,
} from '../sim/ecs/types';
import type { Language } from '../sim/types';

export interface ProductionDagStudioProps {
  lang: Language;
  rupiah: number;
  world: FacilityEcsWorld;
  workers: WorkerSoAStore;
  routes: readonly LogisticsRoute[];
  initialClusterFilter?: StationClusterId | 'all';
  onAddRoute: (route: LogisticsRoute) => void;
  onRemoveRoute: (routeIdx: number) => void;
  onAdjustRouteWorkers: (routeIdx: number, delta: 1 | -1) => void;
  onApplyPreset: (preset: 'pet_chain' | 'organic_bsf_biofuel') => void;
  onUnlockOrUpgradeStation?: (stationId: StationId) => void;
  onSetStationMode?: (stationId: StationId, mode: string) => void;
  onRetrievePort?: (portId: string, materialId: string, kg: number) => void;
}

interface DagNodePos {
  id: string;
  col: 1 | 2 | 3 | 4 | 5;
  x: number;
  y: number;
  kind: 'landfill' | 'station' | 'staging' | 'offtaker';
  stationId?: StationId;
  zoneIdx?: number;
  clusterId?: StationClusterId;
}

const NODE_W = 196;
const NODE_H = 74;
const COL_X: Record<1 | 2 | 3 | 4 | 5, number> = {
  1: 24,
  2: 310,
  3: 596,
  4: 882,
  5: 1168,
};

const CLUSTER_TABS: ReadonlyArray<{ id: StationClusterId | 'all'; labelId: string; labelEn: string }> = [
  { id: 'all', labelId: 'Semua', labelEn: 'All' },
  { id: 'organic_biofuel', labelId: 'C1 Organik', labelEn: 'C1 Organic' },
  { id: 'plastic_upcycling', labelId: 'C2 Plastik', labelEn: 'C2 Plastic' },
  { id: 'paper_textile', labelId: 'C3 Kertas', labelEn: 'C3 Paper' },
  { id: 'metal_glass', labelId: 'C4 Logam', labelEn: 'C4 Metal' },
  { id: 'hazmat_ewaste', labelId: 'C5 B3', labelEn: 'C5 Hazmat' },
  { id: 'green_tech_lab', labelId: 'C6 Lab', labelEn: 'C6 Lab' },
];

function nodeIdForPortRef(ref: PortRef): string {
  switch (ref.kind) {
    case 'landfill_zone':
      return `landfill:${ref.zoneIdx}`;
    case 'machine_in':
    case 'machine_out':
      return `station:${ref.stationId}`;
    case 'staging_pile':
      return 'staging:central';
    case 'offtaker':
      return 'offtaker:pengepul_besar';
  }
}

export function ProductionDagStudio({
  lang,
  rupiah,
  world,
  workers,
  routes,
  initialClusterFilter = 'all',
  onAddRoute,
  onRemoveRoute,
  onAdjustRouteWorkers,
  onApplyPreset,
  onUnlockOrUpgradeStation,
  onSetStationMode,
  onRetrievePort,
}: ProductionDagStudioProps) {
  const [clusterFilter, setClusterFilter] = useState<StationClusterId | 'all'>(
    initialClusterFilter,
  );
  const [zoom, setZoom] = useState<number>(0.88);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 10, y: 12 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );
  const [pendingSource, setPendingSource] = useState<PortRef | null>(null);
  const [inspectedStationId, setInspectedStationId] = useState<StationId | null>(null);

  const flexPoolCount = useMemo(() => {
    let n = 0;
    for (let i = 0; i < workers.count; i++) {
      if (workers.alive[i] && workers.assignedRouteIdx[i] === -1) n++;
    }
    return n;
  }, [workers]);

  const countAssigned = (routeIdx: number): number => {
    let n = 0;
    for (let i = 0; i < workers.count; i++) {
      if (workers.alive[i] && workers.assignedRouteIdx[i] === routeIdx) n++;
    }
    return n;
  };

  // Compute filtered nodes arranged into 5 columns
  const { nodes, nodeMap, canvasHeight } = useMemo(() => {
    const filteredStations =
      clusterFilter === 'all'
        ? STATION_CATALOG
        : STATION_CATALOG.filter((s) => s.clusterId === clusterFilter);

    const colBuckets: Record<1 | 2 | 3 | 4 | 5, DagNodePos[]> = {
      1: [],
      2: [],
      3: [],
      4: [],
      5: [],
    };

    for (const z of LANDFILL_ZONE_EXCAVATION_SPECS) {
      colBuckets[1].push({
        id: `landfill:${z.zoneIdx}`,
        col: 1,
        x: COL_X[1],
        y: 0,
        kind: 'landfill',
        zoneIdx: z.zoneIdx,
      });
    }

    for (const st of filteredStations) {
      const col = DAG_COLUMN_BY_STATION_ID[st.id];
      colBuckets[col].push({
        id: `station:${st.id}`,
        col,
        x: COL_X[col],
        y: 0,
        kind: 'station',
        stationId: st.id,
        clusterId: st.clusterId,
      });
    }

    colBuckets[5].push(
      {
        id: 'staging:central',
        col: 5,
        x: COL_X[5],
        y: 0,
        kind: 'staging',
      },
      {
        id: 'offtaker:pengepul_besar',
        col: 5,
        x: COL_X[5],
        y: 0,
        kind: 'offtaker',
      },
    );

    let maxH = 440;
    for (const c of [1, 2, 3, 4, 5] as const) {
      const list = colBuckets[c];
      for (let i = 0; i < list.length; i++) {
        list[i].y = 42 + i * (NODE_H + 16);
      }
      const h = 60 + list.length * (NODE_H + 16);
      if (h > maxH) maxH = h;
    }

    const allNodes = [
      ...colBuckets[1],
      ...colBuckets[2],
      ...colBuckets[3],
      ...colBuckets[4],
      ...colBuckets[5],
    ];
    const map = new Map<string, DagNodePos>();
    for (const n of allNodes) map.set(n.id, n);

    return { nodes: allNodes, nodeMap: map, canvasHeight: maxH };
  }, [clusterFilter]);

  const handlePortClick = (ref: PortRef) => {
    if (!pendingSource) {
      if (ref.kind === 'landfill_zone' || ref.kind === 'machine_out' || ref.kind === 'staging_pile') {
        setPendingSource(ref);
      }
      return;
    }

    if (ref.kind === 'machine_in' || ref.kind === 'staging_pile' || ref.kind === 'offtaker') {
      if (isCompatibleDagConnection(pendingSource, ref, routes)) {
        const srcName =
          pendingSource.kind === 'landfill_zone'
            ? `ZONA ${pendingSource.zoneIdx + 1}`
            : pendingSource.kind === 'machine_out'
              ? STATION_BY_ID[pendingSource.stationId].nameId
              : 'Staging';
        const dstName =
          ref.kind === 'machine_in'
            ? STATION_BY_ID[ref.stationId].nameId
            : ref.kind === 'staging_pile'
              ? 'Staging'
              : 'Offtaker';
        onAddRoute({
          routeId: `dag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          label: `${srcName} -> ${dstName}`,
          source: pendingSource,
          destination: ref,
          materialFilter: [],
          priority: 2,
          minDispatchKg: 10,
          enabled: true,
        });
        setPendingSource(null);
      }
    }
  };

  const inspectedStation = inspectedStationId ? STATION_BY_ID[inspectedStationId] : null;
  const inspectedMachine = inspectedStationId ? world.machines[inspectedStationId] : null;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Toolbar: Cluster Filter, Presets, Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {CLUSTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setClusterFilter(tab.id)}
              className={`rounded-lg px-2 py-1 text-[10px] font-black transition ${
                clusterFilter === tab.id
                  ? 'bg-sky-400 text-slate-950'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              {lang === 'id' ? tab.labelId : tab.labelEn}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onApplyPreset('pet_chain')}
            className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/25"
          >
            {lang === 'id' ? 'Preset PET' : 'PET Preset'}
          </button>
          <button
            type="button"
            onClick={() => onApplyPreset('organic_bsf_biofuel')}
            className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25"
          >
            {lang === 'id' ? 'Preset BSF' : 'BSF Preset'}
          </button>
          <div className="flex items-center gap-1 rounded-lg bg-white/10 px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.1).toFixed(2)))}
              className="p-0.5 text-slate-200 hover:text-white"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-[10px] font-bold text-slate-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.35, +(z + 0.1).toFixed(2)))}
              className="p-0.5 text-slate-200 hover:text-white"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Connection Banner */}
      <div className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/60 px-3 py-1.5 text-[11px]">
        {pendingSource ? (
          <>
            <span className="font-bold text-amber-300">
              {lang === 'id'
                ? 'Mode Sambung Aktif: Klik Port INPUT HIJAU yang menyala untuk membuat rute pekerja!'
                : 'Connect Mode: Click any glowing GREEN INPUT port to create route!'}
            </span>
            <button
              type="button"
              onClick={() => setPendingSource(null)}
              className="rounded bg-rose-500/25 px-2 py-0.5 text-[10px] font-black text-rose-200"
            >
              {lang === 'id' ? 'Batal' : 'Cancel'}
            </button>
          </>
        ) : (
          <span className="text-slate-300">
            {lang === 'id'
              ? `Klik port Oranye (OUT) lalu port Hijau (IN) yang menyala untuk sambung rute · Pool Fleksibel: ${flexPoolCount} pekerja`
              : `Click Orange (OUT) port then glowing Green (IN) port to connect · Flex Pool: ${flexPoolCount} workers`}
          </span>
        )}
      </div>

      {/* Main DAG Viewport + Optional Node Inspector */}
      <div className="flex flex-col gap-2.5 lg:flex-row">
        <div
          className="relative h-[430px] flex-1 overflow-hidden rounded-2xl border border-white/15 bg-slate-950/90 select-none"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            setDragStart({ x: e.clientX, y: e.clientY, px: pan.x, py: pan.y });
          }}
          onPointerMove={(e) => {
            if (!dragStart) return;
            setPan({
              x: dragStart.px + (e.clientX - dragStart.x),
              y: dragStart.py + (e.clientY - dragStart.y),
            });
          }}
          onPointerUp={() => setDragStart(null)}
          onPointerLeave={() => setDragStart(null)}
        >
          <div
            style={{
              width: 1400,
              height: canvasHeight,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
            }}
            className="relative"
          >
            {/* Column Headers */}
            {(
              [
                [1, lang === 'id' ? '1. ZONA 1–5' : '1. ZONES 1–5'],
                [2, lang === 'id' ? '2. PRA-OLAH' : '2. STAGE 1'],
                [3, lang === 'id' ? '3. PEMROSESAN' : '3. STAGE 2'],
                [4, lang === 'id' ? '4. PUNCAK & LAB' : '4. STAGE 3 & LAB'],
                [5, lang === 'id' ? '5. GUDANG & JUAL' : '5. STAGING & SELL'],
              ] as const
            ).map(([col, title]) => (
              <div
                key={col}
                style={{ left: COL_X[col], top: 10, width: NODE_W }}
                className="absolute text-center text-[10px] font-black tracking-wider text-slate-400 uppercase"
              >
                {title}
              </div>
            ))}

            {/* Bezier SVG Edges */}
            <svg
              width={1400}
              height={canvasHeight}
              className="pointer-events-none absolute inset-0"
            >
              {routes.map((route) => {
                const srcNode = nodeMap.get(nodeIdForPortRef(route.source));
                const dstNode = nodeMap.get(nodeIdForPortRef(route.destination));
                if (!srcNode || !dstNode) return null;
                const x1 = srcNode.x + NODE_W;
                const y1 = srcNode.y + NODE_H / 2;
                const x2 = dstNode.x;
                const y2 = dstNode.y + NODE_H / 2;
                const cx = (x1 + x2) / 2;
                return (
                  <path
                    key={route.routeId}
                    d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    opacity={0.85}
                  />
                );
              })}
            </svg>

            {/* Edge Midpoint Worker Badges */}
            {routes.map((route, idx) => {
              const srcNode = nodeMap.get(nodeIdForPortRef(route.source));
              const dstNode = nodeMap.get(nodeIdForPortRef(route.destination));
              if (!srcNode || !dstNode) return null;
              const mx = (srcNode.x + NODE_W + dstNode.x) / 2;
              const my = (srcNode.y + dstNode.y + NODE_H) / 2;
              const assigned = countAssigned(idx);
              return (
                <div
                  key={`badge_${route.routeId}`}
                  style={{ left: mx - 46, top: my - 13 }}
                  className="absolute z-20 flex items-center gap-1 rounded-full border border-sky-400/50 bg-slate-900/95 px-1.5 py-0.5 text-[10px] font-black text-white shadow"
                >
                  <button
                    type="button"
                    disabled={assigned <= 0}
                    onClick={() => onAdjustRouteWorkers(idx, -1)}
                    className="rounded bg-white/10 p-0.5 hover:bg-white/20 disabled:opacity-30"
                    aria-label="Remove worker from route"
                  >
                    <Minus className="h-2.5 w-2.5" />
                  </button>
                  <span className="min-w-[14px] text-center text-amber-300">{assigned}</span>
                  <button
                    type="button"
                    disabled={flexPoolCount <= 0}
                    onClick={() => onAdjustRouteWorkers(idx, 1)}
                    className="rounded bg-white/10 p-0.5 hover:bg-white/20 disabled:opacity-30"
                    aria-label="Add worker to route"
                  >
                    <Plus className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRoute(idx)}
                    className="ml-0.5 text-rose-400 hover:text-rose-300"
                    aria-label="Delete route"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}

            {/* Nodes */}
            {nodes.map((node) => {
              if (node.kind === 'landfill' && node.zoneIdx !== undefined) {
                const z = LANDFILL_ZONE_EXCAVATION_SPECS[node.zoneIdx];
                const srcRef: PortRef = {
                  kind: 'landfill_zone',
                  zoneIdx: z.zoneIdx,
                  targetItemIds: z.targetItemIds,
                };
                return (
                  <div
                    key={node.id}
                    style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                    className="absolute flex flex-col justify-between rounded-xl border border-amber-400/35 bg-slate-900/95 p-2 text-xs shadow"
                  >
                    <div className="font-extrabold text-amber-300">
                      {lang === 'id' ? z.labelId : z.labelEn}
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      {z.targetItemIds.slice(0, 3).join(', ')}
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePortClick(srcRef)}
                      title="Output Port"
                      className="absolute top-1/2 -right-2.5 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-orange-400 shadow transition hover:scale-110"
                    />
                  </div>
                );
              }

              if (node.kind === 'station' && node.stationId) {
                const st = STATION_BY_ID[node.stationId];
                const m = world.machines[st.id];
                const inRef: PortRef = { kind: 'machine_in', stationId: st.id };
                const outRef: PortRef = { kind: 'machine_out', stationId: st.id };
                const compatible = pendingSource
                  ? isCompatibleDagConnection(pendingSource, inRef, routes)
                  : false;
                const dimmed = Boolean(pendingSource && !compatible);
                const selected = inspectedStationId === st.id;

                return (
                  <div
                    key={node.id}
                    style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                    className={`absolute flex flex-col justify-between rounded-xl border bg-slate-900/95 p-2 text-xs shadow transition ${
                      selected
                        ? 'border-sky-400 ring-2 ring-sky-400/40'
                        : compatible
                          ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                          : 'border-white/15'
                    } ${dimmed ? 'opacity-35' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setInspectedStationId(st.id)}
                      className="flex w-full flex-col text-left"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-extrabold text-white">
                          {lang === 'id' ? st.nameId : st.nameEn}
                        </span>
                        <span className="shrink-0 rounded bg-white/10 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-300">
                          Lv.{m.level}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono text-[9px]">
                        <span className="text-emerald-300">
                          IN {m.inbound.usedKg.toFixed(0)}/{m.inbound.maxKg}
                        </span>
                        <span className="text-orange-300">
                          OUT {m.outbound.usedKg.toFixed(0)}/{m.outbound.maxKg}
                        </span>
                      </div>
                      {m.status === 'OUTPUT_BLOCKED' && (
                        <span className="mt-0.5 inline-flex items-center gap-0.5 text-[9px] font-black text-amber-400">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          BLOCKED
                        </span>
                      )}
                    </button>

                    {/* Green Input Port */}
                    <button
                      type="button"
                      disabled={dimmed}
                      onClick={() => handlePortClick(inRef)}
                      title="Input Port (Hijau)"
                      className={`absolute top-1/2 -left-2.5 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-slate-950 transition ${
                        compatible
                          ? 'scale-125 bg-emerald-400 ring-2 ring-emerald-300'
                          : 'bg-emerald-500/80 hover:scale-110'
                      }`}
                    />
                    {/* Orange Output Port */}
                    <button
                      type="button"
                      onClick={() => handlePortClick(outRef)}
                      title="Output Port (Oranye)"
                      className="absolute top-1/2 -right-2.5 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-orange-400 shadow transition hover:scale-110"
                    />
                  </div>
                );
              }

              // Staging or Offtaker sink
              const isStaging = node.kind === 'staging';
              const destRef: PortRef = isStaging
                ? { kind: 'staging_pile', pileId: CENTRAL_STAGING_PILE_ID }
                : { kind: 'offtaker', buyerId: 'pengepul_besar' };
              const compatible = pendingSource
                ? isCompatibleDagConnection(pendingSource, destRef, routes)
                : false;
              const dimmed = Boolean(pendingSource && !compatible);

              return (
                <div
                  key={node.id}
                  style={{ left: node.x, top: node.y, width: NODE_W, height: NODE_H }}
                  className={`absolute flex flex-col justify-between rounded-xl border bg-slate-900/95 p-2 text-xs shadow ${
                    compatible
                      ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                      : 'border-sky-400/35'
                  } ${dimmed ? 'opacity-35' : ''}`}
                >
                  <div className="font-extrabold text-sky-300">
                    {isStaging
                      ? lang === 'id'
                        ? 'Gudang Antara Pusat'
                        : 'Central Staging'
                      : lang === 'id'
                        ? 'Pengepul / Offtaker'
                        : 'Offtaker Gate'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {isStaging
                      ? `${world.stagingPiles[CENTRAL_STAGING_PILE_ID]?.buffer.usedKg.toFixed(1) ?? 0} kg`
                      : lang === 'id'
                        ? 'Jual komoditas final'
                        : 'Sell final goods'}
                  </div>
                  <button
                    type="button"
                    disabled={dimmed}
                    onClick={() => handlePortClick(destRef)}
                    title="Destination Input"
                    className={`absolute top-1/2 -left-2.5 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-slate-950 transition ${
                      compatible
                        ? 'scale-125 bg-emerald-400 ring-2 ring-emerald-300'
                        : 'bg-emerald-500/80 hover:scale-110'
                    }`}
                  />
                  {isStaging && (
                    <button
                      type="button"
                      onClick={() => handlePortClick(destRef)}
                      title="Staging Output"
                      className="absolute top-1/2 -right-2.5 h-5 w-5 -translate-y-1/2 rounded-full border-2 border-slate-950 bg-orange-400 shadow transition hover:scale-110"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Node Inspector Panel */}
        {inspectedStation && inspectedMachine && (
          <aside className="w-full shrink-0 space-y-2 rounded-2xl border border-sky-400/35 bg-slate-900/90 p-3 text-xs lg:w-64">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold text-sky-300 uppercase">
                  {STATION_CLUSTERS[inspectedStation.clusterId].nameId}
                </div>
                <h4 className="font-extrabold text-white">
                  {lang === 'id' ? inspectedStation.nameId : inspectedStation.nameEn}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setInspectedStationId(null)}
                className="rounded p-1 text-slate-400 hover:bg-white/10"
                aria-label="Close inspector"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="rounded-lg border border-white/10 bg-slate-950/70 p-2 font-mono text-[10px]">
              <div className="text-emerald-300">
                IN: {inspectedMachine.inbound.usedKg.toFixed(1)}/{inspectedMachine.inbound.maxKg} kg
              </div>
              <div className="text-orange-300">
                OUT: {inspectedMachine.outbound.usedKg.toFixed(1)}/{inspectedMachine.outbound.maxKg} kg
              </div>
            </div>

            {onUnlockOrUpgradeStation && inspectedMachine.level < inspectedStation.maxLevel && (() => {
              const cost =
                inspectedMachine.level <= 0
                  ? inspectedStation.upgradeCostsRp[0]
                  : inspectedStation.upgradeCostsRp[inspectedMachine.level];
              return (
                <button
                  type="button"
                  disabled={rupiah < cost}
                  onClick={() => onUnlockOrUpgradeStation(inspectedStation.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-2 text-[11px] font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-40"
                >
                  {inspectedMachine.level <= 0 ? (
                    <Hammer className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {inspectedMachine.level <= 0
                      ? lang === 'id'
                        ? 'Bangun'
                        : 'Build'
                      : `Upgrade Lv.${inspectedMachine.level + 1}`}{' '}
                    ({formatRupiah(cost, lang)})
                  </span>
                </button>
              );
            })()}

            {inspectedStation.modes && inspectedStation.modes.length > 1 && onSetStationMode && (
              <div className="flex gap-1">
                {inspectedStation.modes.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetStationMode(inspectedStation.id, mode)}
                    className={`flex-1 rounded-lg py-1 text-[10px] font-black uppercase ${
                      (inspectedMachine.activeMode ?? inspectedStation.modes![0]) === mode
                        ? 'bg-sky-400 text-slate-950'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            )}

            {onRetrievePort &&
              Object.entries(inspectedMachine.inbound.stacks)
                .filter(([, kg]) => kg > 0.01)
                .map(([matId, kg]) => (
                  <button
                    key={matId}
                    type="button"
                    onClick={() => onRetrievePort(inspectedMachine.inbound.portId, matId, Math.min(kg, 25))}
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 py-1.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>
                      {lang === 'id' ? 'Kuras' : 'Retrieve'} {MATERIAL_BY_ID[matId]?.nameId ?? matId} (
                      {Math.min(kg, 25).toFixed(1)} kg)
                    </span>
                  </button>
                ))}
          </aside>
        )}
      </div>
    </div>
  );
}
