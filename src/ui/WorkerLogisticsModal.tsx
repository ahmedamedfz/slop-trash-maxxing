import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Plus,
  Route,
  Sparkles,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { STATION_CATALOG, type StationId } from '../sim/config/stationCatalog';
import { CENTRAL_STAGING_PILE_ID } from '../sim/ecs/facilityWorld';
import { LANDFILL_ZONE_EXCAVATION_SPECS } from '../sim/ecs/logisticsSystem';
import {
  WORKER_VEHICLE_SPECS,
  WorkerStateCode,
  WorkerStatusReason,
  WorkerVehicleTier,
  type FacilityEcsWorld,
  type LogisticsRoute,
  type PortRef,
  type WorkerSoAStore,
} from '../sim/ecs/types';
import { WORKER_PPE_COSTS, getWorkerDisplayName } from '../sim/ecs/workerSystem';
import type { Language } from '../sim/types';
import { formatRupiah } from '../i18n';
import { UI_THEME } from './theme';

export const WORKER_HIRE_COST_RP = 75_000;
export const WORKER_PPE_COST_RP = 65_000;
export const TIER_25_MIN_STATIONS = 3;
export const TIER_25_MIN_CLEARED_KG = 1_000;

export function isTier25Unlocked(world: FacilityEcsWorld | null | undefined, totalClearedKg: number): boolean {
  if (totalClearedKg >= TIER_25_MIN_CLEARED_KG) return true;
  if (!world) return false;
  let unlocked = 0;
  for (let i = 0; i < STATION_CATALOG.length; i++) {
    if (world.machines[STATION_CATALOG[i].id].level > 0) unlocked++;
  }
  return unlocked >= TIER_25_MIN_STATIONS;
}
export const VEHICLE_UPGRADE_COSTS: Readonly<Record<WorkerVehicleTier, number>> = {
  [WorkerVehicleTier.FOOT]: 0,
  [WorkerVehicleTier.HANDCART]: 15_000,
  [WorkerVehicleTier.PALLET_JACK]: 45_000,
  [WorkerVehicleTier.MOTOR_CART]: 120_000,
  [WorkerVehicleTier.PICKUP_MINI]: 250_000,
};

function tierLabel(tier: WorkerVehicleTier, lang: Language): string {
  switch (tier) {
    case WorkerVehicleTier.FOOT:
      return lang === 'id' ? 'Jalan Kaki (15 kg)' : 'On Foot (15 kg)';
    case WorkerVehicleTier.HANDCART:
      return lang === 'id' ? 'Gerobak Dorong (60 kg)' : 'Handcart (60 kg)';
    case WorkerVehicleTier.PALLET_JACK:
      return lang === 'id' ? 'Troli Karung (150 kg)' : 'Pallet Jack (150 kg)';
    case WorkerVehicleTier.MOTOR_CART:
      return lang === 'id' ? 'Becak Motor (350 kg)' : 'Motor Cart (350 kg)';
    case WorkerVehicleTier.PICKUP_MINI:
      return lang === 'id' ? 'Pick-up Mini (600 kg)' : 'Mini Pick-up (600 kg)';
  }
}

export interface WorkerLogisticsModalProps {
  open: boolean;
  lang: Language;
  rupiah: number;
  world: FacilityEcsWorld;
  workers: WorkerSoAStore;
  routes: readonly LogisticsRoute[];
  /** Increment to force re-render after mutating live SoA worker store / routes. */
  revision: number;
  onClose: () => void;
  onHireWorker: () => void;
  onUpgradeWorkerVehicle: (workerIdx: number, nextTier: WorkerVehicleTier) => void;
  onAddRoute: (route: LogisticsRoute) => void;
  onRemoveRoute: (routeIdx: number) => void;
  onAdjustRouteWorkers: (routeIdx: number, delta: 1 | -1) => void;
  onApplyPreset: (preset: 'pet_chain' | 'organic_bsf_biofuel') => void;
  onSetShowRoutes: (visible: boolean) => void;
  /** Phase G2: Worker PPE upgrade (allows hauling Group E B3 without HAZMAT_REFUSAL). */
  workerPpeUnlocked?: boolean;
  onUnlockWorkerPpe?: () => void;
  /** M1.4: Per-worker PPE upgrade & bulk upgrade. */
  onUpgradeWorkerPpe?: (workerIdx: number) => void;
  onUpgradeAllWorkersPpe?: () => void;
  /** Phase G2: Peluit Mandor ([V]) trigger & remaining cooldown. */
  whistleCooldownSec?: number;
  onTriggerWhistle?: () => void;
}

type ModalTab = 'routes' | 'fleet';

function encodePortRef(ref: PortRef): string {
  if (ref.kind === 'landfill_zone') return `landfill:${ref.zoneIdx}`;
  if (ref.kind === 'staging_pile') return `staging:${ref.pileId}`;
  if (ref.kind === 'offtaker') return `offtaker:${ref.buyerId}`;
  return `${ref.kind}:${ref.stationId}`;
}

function decodePortRef(encoded: string, isSource: boolean): PortRef {
  const [kind, id] = encoded.split(':');
  if (kind === 'landfill') {
    const zIdx = Number(id) || 0;
    const spec = LANDFILL_ZONE_EXCAVATION_SPECS[zIdx] ?? LANDFILL_ZONE_EXCAVATION_SPECS[0];
    return {
      kind: 'landfill_zone',
      zoneIdx: spec.zoneIdx,
      targetItemIds: spec.targetItemIds,
    };
  }
  if (kind === 'staging') {
    return { kind: 'staging_pile', pileId: id || CENTRAL_STAGING_PILE_ID };
  }
  if (kind === 'offtaker') {
    return {
      kind: 'offtaker',
      buyerId: (id as 'lapak_loak' | 'pengepul_besar' | 'pabrik_offtaker' | 'pemda_b3') || 'pengepul_besar',
    };
  }
  if (isSource) {
    return { kind: 'machine_out', stationId: id as StationId };
  }
  return { kind: 'machine_in', stationId: id as StationId };
}

function describePortRef(ref: PortRef, lang: Language): string {
  if (ref.kind === 'landfill_zone') {
    const z = LANDFILL_ZONE_EXCAVATION_SPECS[ref.zoneIdx] ?? LANDFILL_ZONE_EXCAVATION_SPECS[0];
    return lang === 'id' ? z.labelId : z.labelEn;
  }
  if (ref.kind === 'staging_pile') return lang === 'id' ? 'Gudang Antara Pusat' : 'Central Staging Yard';
  if (ref.kind === 'offtaker') return lang === 'id' ? 'Pengepul / Offtaker' : 'Collector / Offtaker';
  const def = STATION_CATALOG.find((s) => s.id === ref.stationId);
  const name = def ? (lang === 'id' ? def.nameId : def.nameEn) : ref.stationId;
  return ref.kind === 'machine_in'
    ? `${name} (${lang === 'id' ? 'In' : 'In'})`
    : `${name} (${lang === 'id' ? 'Out' : 'Out'})`;
}

export function WorkerLogisticsModal({
  open,
  lang,
  rupiah,
  world,
  workers,
  routes,
  revision,
  onClose,
  onHireWorker,
  onUpgradeWorkerVehicle,
  onAddRoute,
  onRemoveRoute,
  onAdjustRouteWorkers,
  onApplyPreset,
  onSetShowRoutes,
  workerPpeUnlocked = false,
  onUnlockWorkerPpe,
  onUpgradeWorkerPpe,
  onUpgradeAllWorkersPpe,
  whistleCooldownSec = 0,
  onTriggerWhistle,
}: WorkerLogisticsModalProps) {
  const [tab, setTab] = useState<ModalTab>('routes');
  const [newSource, setNewSource] = useState('landfill:0');
  const [newDest, setNewDest] = useState('machine_in:plastic_washer');

  useEffect(() => {
    if (!open) return;
    onSetShowRoutes(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      onSetShowRoutes(false);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, onSetShowRoutes]);

  if (!open) return null;

  // Force read revision for fresh live SoA snapshot
  void revision;

  const blockedStations = STATION_CATALOG.filter(
    (st) => world.machines[st.id]?.status === 'OUTPUT_BLOCKED',
  );

  const countAssigned = (routeIdx: number): number => {
    let n = 0;
    for (let i = 0; i < workers.count; i++) {
      if (workers.alive[i] && workers.assignedRouteIdx[i] === routeIdx) n++;
    }
    return n;
  };

  let flexPoolCount = 0;
  for (let i = 0; i < workers.count; i++) {
    if (workers.alive[i] && workers.assignedRouteIdx[i] === -1) flexPoolCount++;
  }

  const handleCreateRoute = () => {
    const src = decodePortRef(newSource, true);
    const dst = decodePortRef(newDest, false);
    if (encodePortRef(src) === encodePortRef(dst)) return;
    onAddRoute({
      routeId: `route_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      label: `${describePortRef(src, lang)} → ${describePortRef(dst, lang)}`,
      source: src,
      destination: dst,
      materialFilter: [],
      priority: 2,
      minDispatchKg: 5,
      enabled: true,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-sm">
      <div
        className={`flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl ${UI_THEME.cardBorder} ${UI_THEME.cardSurface}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/15 px-4 py-3">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-amber-300" />
            <div>
              <h2 className="text-sm font-black tracking-wide text-white">
                {lang === 'id'
                  ? 'Pos Pekerja & Logistik (Tanpa Conveyor)'
                  : 'Worker Hub & Logistics (No Conveyor)'}
              </h2>
              <p className="text-[11px] text-slate-300">
                {lang === 'id'
                  ? `${workers.count} pekerja • ${flexPoolCount} Flexible Pool • Saldo ${formatRupiah(rupiah)}`
                  : `${workers.count} workers • ${flexPoolCount} Flexible Pool • Balance ${formatRupiah(rupiah)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/15 p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
            aria-label={lang === 'id' ? 'Tutup' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* OUTPUT_BLOCKED warnings */}
        {blockedStations.length > 0 && (
          <div className="flex items-center gap-2 border-b border-amber-400/30 bg-amber-500/15 px-4 py-2 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            <span className="font-semibold">
              {lang === 'id'
                ? `Output Penuh (OUTPUT_BLOCKED): ${blockedStations.map((s) => s.nameId).join(', ')}. Tugaskan pekerja ke Pengepul atau Gudang!`
                : `Output Full (OUTPUT_BLOCKED): ${blockedStations.map((s) => s.nameEn).join(', ')}. Assign workers to Offtaker or Staging!`}
            </span>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 border-b border-white/10 px-4 py-2">
          <button
            type="button"
            onClick={() => setTab('routes')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'routes'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-white/10 text-slate-200 hover:bg-white/20'
            }`}
          >
            <Route className="h-3.5 w-3.5" />
            {lang === 'id' ? `Rute Logistik (${routes.length})` : `Logistics Routes (${routes.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('fleet')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'fleet'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-white/10 text-slate-200 hover:bg-white/20'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            {lang === 'id' ? `Armada Pekerja (${workers.count})` : `Worker Fleet (${workers.count})`}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {tab === 'routes' ? (
            <>
              {/* 3-Click Route Creator */}
              <div className="rounded-xl border border-white/15 bg-slate-900/70 p-3">
                <div className="mb-2 text-[11px] font-black uppercase tracking-wider text-emerald-300">
                  {lang === 'id' ? 'Buat Rute Baru (3-Klik)' : 'Create Route (3-Click)'}
                </div>
                <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto_1fr_auto]">
                  <select
                    value={newSource}
                    onChange={(e) => setNewSource(e.target.value)}
                    className="min-w-0 w-full rounded-lg border border-white/20 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    {LANDFILL_ZONE_EXCAVATION_SPECS.map((z) => (
                      <option key={`src_z${z.zoneIdx}`} value={`landfill:${z.zoneIdx}`}>
                        {lang === 'id'
                          ? `Ambil: ${z.labelId} (${z.strataLabelId})`
                          : `From: ${z.labelEn} (${z.strataLabelEn})`}
                      </option>
                    ))}
                    <option value={`staging:${CENTRAL_STAGING_PILE_ID}`}>
                      {lang === 'id' ? 'Ambil: Gudang Antara Pusat' : 'From: Central Staging Yard'}
                    </option>
                    {STATION_CATALOG.map((st) => (
                      <option key={`src_${st.id}`} value={`machine_out:${st.id}`}>
                        {lang === 'id' ? `Out: ${st.nameId}` : `Out: ${st.nameEn}`}
                      </option>
                    ))}
                  </select>
                  <ArrowRight className="mx-auto hidden h-4 w-4 text-slate-400 sm:block" />
                  <select
                    value={newDest}
                    onChange={(e) => setNewDest(e.target.value)}
                    className="min-w-0 w-full rounded-lg border border-white/20 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="offtaker:pengepul_besar">
                      {lang === 'id' ? 'Jual: Pengepul / Offtaker' : 'Sell: Collector / Offtaker'}
                    </option>
                    <option value={`staging:${CENTRAL_STAGING_PILE_ID}`}>
                      {lang === 'id' ? 'Simpan: Gudang Antara Pusat' : 'Store: Central Staging Yard'}
                    </option>
                    {STATION_CATALOG.map((st) => (
                      <option key={`dst_${st.id}`} value={`machine_in:${st.id}`}>
                        {lang === 'id' ? `In: ${st.nameId}` : `In: ${st.nameEn}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCreateRoute}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {lang === 'id' ? 'Tambah' : 'Add'}
                  </button>
                </div>

                {/* Educational Presets */}
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                    <Sparkles className="h-3 w-3 text-amber-300" />
                    {lang === 'id' ? 'Preset Edukatif:' : 'Educational Presets:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onApplyPreset('pet_chain')}
                    className="rounded-md border border-sky-400/40 bg-sky-500/15 px-2 py-1 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/25"
                  >
                    {lang === 'id' ? 'Rantai PET Lengkap' : 'Full PET Chain'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onApplyPreset('organic_bsf_biofuel')}
                    className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/25"
                  >
                    {lang === 'id' ? 'Organik BSF → Biodiesel' : 'Organic BSF → Biodiesel'}
                  </button>
                </div>
              </div>

              {/* Route List */}
              {routes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-6 text-center text-xs text-slate-400">
                  {lang === 'id'
                    ? 'Belum ada rute aktif. Tambah rute di atas atau pilih Preset Edukatif.'
                    : 'No active routes yet. Create one above or load an Educational Preset.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {routes.map((route, idx) => {
                    const assigned = countAssigned(idx);
                    return (
                      <div
                        key={route.routeId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/15 bg-slate-900/60 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-white">
                            {describePortRef(route.source, lang)} →{' '}
                            {describePortRef(route.destination, lang)}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {lang === 'id' ? 'Min angkut' : 'Min haul'}: {route.minDispatchKg} kg
                            {route.materialFilter.length > 0
                              ? ` • ${route.materialFilter.join(', ')}`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAdjustRouteWorkers(idx, -1)}
                            disabled={assigned <= 0}
                            className="h-6 w-6 rounded bg-white/10 text-xs font-black text-white disabled:opacity-35"
                          >
                            -
                          </button>
                          <span className="min-w-[2.2rem] text-center font-mono text-xs font-bold text-amber-300">
                            {assigned}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustRouteWorkers(idx, 1)}
                            disabled={flexPoolCount <= 0}
                            className="h-6 w-6 rounded bg-white/10 text-xs font-black text-white disabled:opacity-35"
                          >
                            +
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveRoute(idx)}
                            className="ml-1 rounded p-1 text-rose-300 transition hover:bg-rose-500/20"
                            aria-label={lang === 'id' ? 'Hapus rute' : 'Remove route'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Hire Worker Bar */}
              <div className="flex items-center justify-between rounded-xl border border-white/15 bg-slate-900/70 px-3 py-2.5">
                <div className="text-xs text-slate-200">
                  <div className="font-bold text-white">
                    {lang === 'id' ? 'Rekrut Pekerja Baru' : 'Hire New Worker'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {lang === 'id'
                      ? 'Mulai jalan kaki (15 kg); langsung masuk Flexible Pool.'
                      : 'Starts on foot (15 kg); joins Flexible Pool immediately.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onHireWorker}
                  disabled={rupiah < WORKER_HIRE_COST_RP}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {formatRupiah(WORKER_HIRE_COST_RP)}
                </button>
              </div>

              {/* Phase G2: Worker PPE & Peluit Mandor */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2">
                  <div>
                    <div className="text-[11px] font-black text-rose-200">
                      {lang === 'id' ? 'APD Pekerja (Lv.1–4)' : 'Worker PPE (Lv.1–4)'}
                    </div>
                    <div className="text-[10px] text-slate-300">
                      {lang === 'id'
                        ? 'Lv.3 Hazmat buka ZONA 5 (B3)'
                        : 'Lv.3 Hazmat unlocks ZONE 5 (B3)'}
                    </div>
                  </div>
                  {onUpgradeAllWorkersPpe ? (
                    <button
                      type="button"
                      disabled={workers.count === 0}
                      onClick={onUpgradeAllWorkersPpe}
                      className="rounded-lg bg-rose-400 px-2.5 py-1 text-[10px] font-black text-slate-950 transition hover:bg-rose-300 disabled:opacity-40"
                    >
                      {lang === 'id' ? 'Upgrade Massal' : 'Upgrade All'}
                    </button>
                  ) : workerPpeUnlocked ? (
                    <span className="rounded bg-emerald-500/25 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                      ON
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={rupiah < WORKER_PPE_COST_RP || !onUnlockWorkerPpe}
                      onClick={onUnlockWorkerPpe}
                      className="rounded-lg bg-rose-400 px-2.5 py-1 text-[10px] font-black text-slate-950 transition hover:bg-rose-300 disabled:opacity-40"
                    >
                      {formatRupiah(WORKER_PPE_COST_RP)}
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2">
                  <div>
                    <div className="text-[11px] font-black text-amber-200">
                      {lang === 'id' ? 'Peluit Mandor [V]' : 'Foreman Whistle [V]'}
                    </div>
                    <div className="text-[10px] text-slate-300">
                      {lang === 'id' ? 'Radius 35m • +25% 15 dtk' : '35m radius • +25% 15s'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={whistleCooldownSec > 0 || !onTriggerWhistle}
                    onClick={onTriggerWhistle}
                    className="rounded-lg bg-amber-400 px-2.5 py-1 text-[10px] font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-40"
                  >
                    {whistleCooldownSec > 0
                      ? `${Math.ceil(whistleCooldownSec)}s`
                      : lang === 'id'
                        ? 'Tiup!'
                        : 'Blow!'}
                  </button>
                </div>
              </div>

              {/* Fleet List */}
              <div className="space-y-1.5">
                {Array.from({ length: workers.count }).map((_, i) => {
                  const tier = workers.vehicleTier[i] as WorkerVehicleTier;
                  const nextTier =
                    tier < WorkerVehicleTier.PICKUP_MINI
                      ? ((tier + 1) as WorkerVehicleTier)
                      : null;
                  const upgradeCost = nextTier !== null ? VEHICLE_UPGRADE_COSTS[nextTier] : 0;
                  const ppeLvl = workers.ppeLevel[i];
                  const nextPpeCost = WORKER_PPE_COSTS[ppeLvl + 1];
                  const reason = workers.statusReason[i];
                  const spec = WORKER_VEHICLE_SPECS[tier];
                  return (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-white">
                          <span>
                            {getWorkerDisplayName(i)} —{' '}
                            <span className="text-amber-300">{tierLabel(tier, lang)}</span>
                          </span>
                          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                            APD Lv.{ppeLvl}
                          </span>
                          {workers.state[i] === WorkerStateCode.SLACKING_WARUNG && (
                            <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[9px] font-black text-amber-200">
                              {lang === 'id' ? 'NGOPI LAMA' : 'SLACKING'}
                            </span>
                          )}
                          {workers.state[i] === WorkerStateCode.CART_FLAT_TIRE && (
                            <span className="rounded bg-orange-500/25 px-1.5 py-0.5 text-[9px] font-black text-orange-200">
                              {lang === 'id' ? 'BAN KEMPES [E]' : 'FLAT TIRE [E]'}
                            </span>
                          )}
                          {workers.state[i] === WorkerStateCode.HAZMAT_REFUSAL && (
                            <span className="rounded bg-rose-500/30 px-1.5 py-0.5 text-[9px] font-black text-rose-200">
                              {lang === 'id' ? 'TOLAK B3!' : 'NO HAZMAT PPE'}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {lang === 'id' ? 'Stamina' : 'Stamina'}: {Math.round(workers.stamina[i])}% •{' '}
                          {spec.speedMps} m/s
                          {reason === WorkerStatusReason.WAITING_DEST_FULL &&
                            (lang === 'id' ? ' • Menunggu ruang input' : ' • Waiting dest space')}
                          {reason === WorkerStatusReason.WAITING_SOURCE_EMPTY &&
                            (lang === 'id' ? ' • Menunggu stok sumber' : ' • Waiting source')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {nextPpeCost !== undefined && onUpgradeWorkerPpe && (
                          <button
                            type="button"
                            onClick={() => onUpgradeWorkerPpe(i)}
                            disabled={rupiah < nextPpeCost}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-35"
                          >
                            APD Lv.{ppeLvl + 1} ({formatRupiah(nextPpeCost)})
                          </button>
                        )}
                      {nextTier !== null ? (
                        <button
                          type="button"
                          onClick={() => onUpgradeWorkerVehicle(i, nextTier)}
                          disabled={rupiah < upgradeCost}
                          className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-35"
                        >
                          {lang === 'id' ? 'Upgrade' : 'Upgrade'} {formatRupiah(upgradeCost)}
                        </button>
                      ) : (
                        <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                          MAX
                        </span>
                      )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
