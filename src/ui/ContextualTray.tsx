import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  BookOpen,
  Bot,
  Coffee,
  Coins,
  Hammer,
  MapPin,
  PackageCheck,
  RotateCcw,
  Scale,
  Shield,
  Trash2,
  Truck,
  User,
  Wrench,
} from 'lucide-react';
import { MATERIAL_BY_ID } from '../sim/config/materialCatalog';
import { RECIPES_BY_STATION_ID } from '../sim/config/recipeCatalog';
import {
  STATION_BY_ID,
  STATION_CLUSTERS,
  type StationClusterId,
  type StationId,
} from '../sim/config/stationCatalog';
import { WASTE_BY_ID } from '../sim/config/wasteCatalog';
import type { ActiveMandorHub, ActiveStationPort } from '../scene/GameScene';
import {
  WORKER_VEHICLE_SPECS,
  WorkerStateCode,
  WorkerStatusReason,
  type FacilityEcsWorld,
  type LogisticsRoute,
  type WorkerSoAStore,
  type WorkerVehicleTier,
} from '../sim/ecs/types';
import { WORKER_PPE_COSTS, getWorkerDisplayName } from '../sim/ecs/workerSystem';
import { OJEK_PANGKALAN_STOPS, type OjekPangkalanStop } from '../sim/worldLayout';
import type {
  GameState,
  Language,
  PadId,
  SimAction,
  WasteGroup,
} from '../sim/types';
import { formatGroupShort, formatRupiah, getTranslations } from '../i18n';
import { UI_THEME } from './theme';

export interface ContextualTrayProps {
  state: GameState;
  lang: Language;
  activePad: PadId | null;
  activeStationPort?: ActiveStationPort | null;
  activeOjekStop?: OjekPangkalanStop | null;
  activeMandorHub?: ActiveMandorHub | null;
  nearbyWorkerIdx?: number | null;
  onDispatch: (action: SimAction) => void;
  onOpenEncyclopedia?: () => void;
  onOpenWorkers?: (clusterFilter?: StationClusterId | 'all') => void;
  liveFacilityWorld?: FacilityEcsWorld | null;
  liveWorkers?: WorkerSoAStore | null;
  liveRoutes?: readonly LogisticsRoute[] | null;
  onPickupPort?: (portId: string, materialId: string, kg: number) => void;
  onRetrievePort?: (portId: string, materialId: string, kg: number) => void;
  onDropCargo?: () => void;
  onUnlockOrUpgradeStation?: (stationId: StationId) => void;
  onDepositCargoToPort?: (portId: string) => void;
  onDepositInventoryToStation?: (stationId: StationId) => void;
  onSetStationMode?: (stationId: StationId, mode: string) => void;
  onSellCarriedCargo?: () => void;
  onUseOjekFastTravel?: (stop: OjekPangkalanStop, costRp: number) => void;
  onGiveWorkerCoffee?: (workerIdx: number) => void;
  onPatchWorkerTire?: (workerIdx: number) => void;
  onUpgradeWorkerPpe?: (workerIdx: number) => void;
  onUpgradeWorkerVehicle?: (workerIdx: number) => void;
  onChangeWorkerRoute?: (workerIdx: number, routeId: number) => void;
  /** Phase G1: Manual [E] nguli effort (+60% speed) on active/processing station. */
  onNguliBoost?: (stationId: StationId) => void;
  nguliBoostActive?: boolean;
}

interface LapakPreview {
  cleanCount: number;
  cleanRp: number;
  dirtyCount: number;
  dirtyRp: number;
  rejectedCount: number;
  byGroup: Array<{ group: WasteGroup; count: number; rp: number; hasDirty: boolean }>;
}

function isToolRackPad(pad: PadId): boolean {
  return (
    pad === 'rack_bags' ||
    pad === 'rack_ppe' ||
    pad === 'rack_tools' ||
    pad === 'rack_carts'
  );
}

function Keycap({ active = true }: { active?: boolean }) {
  return (
    <kbd
      className={`${UI_THEME.keycap} ${
        active ? UI_THEME.keycapInline : UI_THEME.keycapMuted
      }`}
    >
      F
    </kbd>
  );
}

function computeLapakPreview(state: GameState): LapakPreview {
  let cleanCount = 0;
  let cleanRp = 0;
  let dirtyCount = 0;
  let dirtyRp = 0;
  let rejectedCount = 0;

  const groupMap: Partial<Record<WasteGroup, { count: number; rp: number; hasDirty: boolean }>> =
    {};

  for (const entry of Object.values(state.inventory)) {
    if (entry.count <= 0) continue;
    const item = WASTE_BY_ID[entry.itemId];
    if (!item) continue;

    const isRecyclable = item.tags.includes('Recyclable') && !item.tags.includes('Toxic');
    if (!isRecyclable) {
      rejectedCount += entry.count;
      continue;
    }

    const isDirtyTag = item.tags.includes('Dirty');
    const cleanUnits = isDirtyTag ? Math.min(entry.count, entry.washedCount) : entry.count;
    const dirtyUnits = isDirtyTag ? Math.max(0, entry.count - cleanUnits) : 0;

    const unitFullRp = item.unitWeightKg * item.baseRawRpPerKg;
    const itemCleanRp = Math.round(cleanUnits * unitFullRp);
    const itemDirtyRp = Math.round(dirtyUnits * unitFullRp * 0.4);

    cleanCount += cleanUnits;
    cleanRp += itemCleanRp;
    dirtyCount += dirtyUnits;
    dirtyRp += itemDirtyRp;

    const existing = groupMap[item.group] ?? { count: 0, rp: 0, hasDirty: false };
    existing.count += cleanUnits + dirtyUnits;
    existing.rp += itemCleanRp + itemDirtyRp;
    existing.hasDirty = existing.hasDirty || dirtyUnits > 0;
    groupMap[item.group] = existing;
  }

  const orderedGroups: WasteGroup[] = ['C', 'B', 'D', 'A', 'E'];
  const byGroup = orderedGroups
    .filter((g) => (groupMap[g]?.count ?? 0) > 0)
    .map((g) => ({
      group: g,
      count: groupMap[g]!.count,
      rp: groupMap[g]!.rp,
      hasDirty: groupMap[g]!.hasDirty,
    }));

  return { cleanCount, cleanRp, dirtyCount, dirtyRp, rejectedCount, byGroup };
}

export function ContextualTray({
  state,
  lang,
  activePad,
  activeStationPort,
  activeOjekStop,
  activeMandorHub,
  nearbyWorkerIdx,
  onDispatch,
  onOpenEncyclopedia,
  onOpenWorkers,
  liveFacilityWorld,
  liveWorkers,
  liveRoutes,
  onPickupPort,
  onRetrievePort,
  onDropCargo,
  onUnlockOrUpgradeStation,
  onDepositCargoToPort,
  onDepositInventoryToStation,
  onSetStationMode,
  onSellCarriedCargo,
  onUseOjekFastTravel,
  onGiveWorkerCoffee,
  onPatchWorkerTire,
  onUpgradeWorkerPpe,
  onUpgradeWorkerVehicle,
  onChangeWorkerRoute,
  onNguliBoost,
  nguliBoostActive,
}: ContextualTrayProps) {
  // F4: In-world 45-pad I/O card for ALL 22 stations + central staging yard
  if (activeStationPort && liveFacilityWorld) {
    const cargo = state.player.carriedCargo;
    if (activeStationPort.kind === 'staging') {
      const buf = liveFacilityWorld.stagingPiles[activeStationPort.pileId]?.buffer;
      const entries = buf ? Object.entries(buf.stacks).filter(([, kg]) => kg > 0.01) : [];
      return (
        <section
          className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-amber-400/45 p-3.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-amber-300">
              {lang === 'id' ? 'Gudang Antara Pusat' : 'Central Staging Yard'}
            </h3>
            <span className="font-mono text-[11px] font-bold text-slate-300">
              {buf ? `${buf.usedKg.toFixed(1)} / ${buf.maxKg} kg` : '0 kg'}
            </span>
          </div>
          {cargo && onDepositCargoToPort && (
            <button
              type="button"
              onClick={() => onDepositCargoToPort(activeStationPort.portId)}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-black text-slate-950 transition hover:bg-amber-300"
            >
              <Keycap />
              <span>
                {lang === 'id'
                  ? `Turunkan Kargo (${MATERIAL_BY_ID[cargo.materialId]?.nameId ?? cargo.materialId} · ${cargo.kg.toFixed(1)} kg)`
                  : `Drop Cargo (${MATERIAL_BY_ID[cargo.materialId]?.nameEn ?? cargo.materialId} · ${cargo.kg.toFixed(1)} kg)`}
              </span>
            </button>
          )}
          {entries.length > 0 && onPickupPort && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {entries.map(([matId, kg]) => (
                <button
                  key={matId}
                  type="button"
                  disabled={Boolean(cargo)}
                  onClick={() => onPickupPort(activeStationPort.portId, matId, Math.min(kg, 25))}
                  className="rounded-lg border border-orange-400/40 bg-orange-500/20 px-2.5 py-1 text-[11px] font-bold text-orange-200 disabled:opacity-40"
                >
                  {lang === 'id' ? 'Angkat' : 'Hoist'} {MATERIAL_BY_ID[matId]?.nameId ?? matId} (
                  {Math.min(kg, 25).toFixed(1)} kg)
                </button>
              ))}
            </div>
          )}
        </section>
      );
    }

    const stDef = STATION_BY_ID[activeStationPort.stationId];
    const m = liveFacilityWorld.machines[activeStationPort.stationId];
    const recipes = RECIPES_BY_STATION_ID[activeStationPort.stationId] ?? [];
    const batchMinKg =
      recipes.length > 0
        ? Math.min(...recipes.map((r) => r.inputs.reduce((s, ing) => s + ing.kg, 0)))
        : 5;
    const isLocked = m.level <= 0;
    const upgradeCost = !isLocked && m.level < stDef.maxLevel
      ? stDef.upgradeCostsRp[m.level]
      : stDef.upgradeCostsRp[0];
    const outEntries = Object.entries(m.outbound.stacks).filter(([, kg]) => kg > 0.01);

    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl p-3.5 sm:bottom-5 ${UI_THEME.cardBorder} ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                  activeStationPort.direction === 'in'
                    ? 'bg-emerald-500/25 text-emerald-300'
                    : 'bg-orange-500/25 text-orange-300'
                }`}
              >
                {activeStationPort.direction === 'in'
                  ? lang === 'id'
                    ? 'INPUT HIJAU'
                    : 'GREEN INPUT'
                  : lang === 'id'
                    ? 'OUTPUT ORANYE'
                    : 'ORANGE OUTPUT'}
              </span>
              <h3 className="truncate text-sm font-extrabold text-white">
                {lang === 'id' ? stDef.nameId : stDef.nameEn}
              </h3>
              {!isLocked && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  Lv.{m.level}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
              {lang === 'id' ? stDef.descId : stDef.descEn}
            </p>
          </div>
          {m.status === 'OUTPUT_BLOCKED' && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/25 px-2 py-0.5 text-[10px] font-black text-amber-300">
              <AlertTriangle className="h-3 w-3" />
              OUTPUT_BLOCKED
            </span>
          )}
        </div>

        {isLocked ? (
          <button
            type="button"
            disabled={state.rupiah < upgradeCost}
            onClick={() => onUnlockOrUpgradeStation?.(stDef.id)}
            className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-2 text-xs font-black text-slate-950 shadow transition active:scale-95 disabled:opacity-45"
          >
            <Keycap />
            <Hammer className="h-4 w-4" />
            <span>
              {lang === 'id' ? 'Bangun Stasiun' : 'Build Station'} ({formatRupiah(upgradeCost, lang)})
            </span>
          </button>
        ) : (
          <div className="mt-2.5 space-y-2">
            {/* Batch Threshold & Buffer Strip */}
            <div className="rounded-xl border border-white/10 bg-slate-900/75 px-2.5 py-1.5 text-[10px]">
              <div className="flex items-center justify-between font-mono font-bold">
                <span className="text-emerald-300">
                  IN {m.inbound.usedKg.toFixed(1)}/{m.inbound.maxKg} kg (min {batchMinKg} kg)
                </span>
                <span className="text-orange-300">
                  OUT {m.outbound.usedKg.toFixed(1)}/{m.outbound.maxKg} kg
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${Math.min(100, (m.inbound.usedKg / Math.max(1, batchMinKg)) * 100)}%` }}
                />
              </div>
            </div>

            {/* Mode Switcher */}
            {stDef.modes && stDef.modes.length > 1 && onSetStationMode && (
              <div className="flex gap-1.5">
                {stDef.modes.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetStationMode(stDef.id, mode)}
                    className={`flex-1 rounded-lg px-2 py-1 text-[10px] font-black uppercase transition ${
                      (m.activeMode ?? stDef.modes![0]) === mode
                        ? 'bg-sky-400 text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/20'
                    }`}
                  >
                    Mode: {mode}
                  </button>
                ))}
              </div>
            )}

            {/* Green Input Actions */}
            {activeStationPort.direction === 'in' && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap gap-1.5">
                  {cargo && onDepositCargoToPort && (
                    <button
                      type="button"
                      onClick={() => onDepositCargoToPort(m.inbound.portId)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
                    >
                      <Keycap />
                      <span>
                        {lang === 'id'
                          ? `Setor Kargo (${cargo.kg.toFixed(1)} kg)`
                          : `Deposit Cargo (${cargo.kg.toFixed(1)} kg)`}
                      </span>
                    </button>
                  )}
                  {onDepositInventoryToStation && (
                    <button
                      type="button"
                      onClick={() => onDepositInventoryToStation(stDef.id)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30"
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                      <span>{lang === 'id' ? 'Setor dari Tas' : 'Deposit from Bag'}</span>
                    </button>
                  )}
                </div>
                {/* Kuras / Retrieve Input Port */}
                {onRetrievePort &&
                  Object.entries(m.inbound.stacks)
                    .filter(([, kg]) => kg > 0.01)
                    .map(([matId, kg]) => {
                      const mat = MATERIAL_BY_ID[matId];
                      const takeKg = Math.min(kg, 25);
                      return (
                        <button
                          key={`ret_${matId}`}
                          type="button"
                          disabled={Boolean(cargo)}
                          onClick={() => onRetrievePort(m.inbound.portId, matId, takeKg)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>
                            {lang === 'id' ? 'Kuras Input:' : 'Retrieve:'}{' '}
                            {mat ? (lang === 'id' ? mat.nameId : mat.nameEn) : matId} (
                            {takeKg.toFixed(1)} kg)
                          </span>
                        </button>
                      );
                    })}
              </div>
            )}

            {/* Orange Output Actions (Hoist to Physical Cargo!) */}
            {activeStationPort.direction === 'out' && (
              <div className="space-y-1.5">
                {outEntries.length === 0 ? (
                  <div className="text-center text-[11px] text-slate-400">
                    {lang === 'id' ? 'Output pad masih kosong.' : 'Output pad is empty.'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {outEntries.map(([matId, kg]) => {
                      const mat = MATERIAL_BY_ID[matId];
                      const pickKg = Math.min(kg, Math.max(mat?.unitWeightKg ?? 25, 25));
                      return (
                        <button
                          key={matId}
                          type="button"
                          disabled={Boolean(cargo)}
                          onClick={() => onPickupPort?.(m.outbound.portId, matId, pickKg)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-orange-400 px-3 py-1.5 text-[11px] font-black text-slate-950 transition hover:bg-orange-300 disabled:opacity-40"
                        >
                          <Keycap />
                          <span>
                            {lang === 'id' ? 'Angkat' : 'Hoist'}{' '}
                            {mat ? (lang === 'id' ? mat.nameId : mat.nameEn) : matId} (
                            {pickKg.toFixed(1)} kg)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Phase G1: Manual [E] Nguli Boost */}
            {onNguliBoost && (m.status === 'PROCESSING' || m.inbound.usedKg > 0) && (
              <button
                type="button"
                onClick={() => onNguliBoost(stDef.id)}
                className={`flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-black transition active:scale-95 ${
                  nguliBoostActive
                    ? 'bg-amber-300 text-slate-950 ring-2 ring-amber-200'
                    : 'border border-amber-400/45 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                }`}
              >
                <kbd className="rounded bg-slate-950/60 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                  E
                </kbd>
                <span>
                  {nguliBoostActive
                    ? lang === 'id'
                      ? 'Gas Nguli! (+60% Speed Aktif)'
                      : 'Nguli Boost! (+60% Speed Active)'
                    : lang === 'id'
                      ? 'Bantu Nguli (+60% Speed)'
                      : 'Manual Assist (+60% Speed)'}
                </span>
              </button>
            )}

            {/* Upgrade Button */}
            {m.level < stDef.maxLevel && onUnlockOrUpgradeStation && (
              <button
                type="button"
                disabled={state.rupiah < upgradeCost}
                onClick={() => onUnlockOrUpgradeStation(stDef.id)}
                className="flex w-full items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/10 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-white/20 disabled:opacity-35"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>
                  {lang === 'id' ? `Upgrade Lv.${m.level + 1}` : `Upgrade Lv.${m.level + 1}`} (
                  {formatRupiah(upgradeCost, lang)})
                </span>
              </button>
            )}
          </div>
        )}
      </section>
    );
  }
  // M3.1: Pos Mandor Utama & 6 Cluster Gate Kiosks [F] Semi-Diegetic Hub Card
  if (activeMandorHub && onOpenWorkers) {
    const isMain = activeMandorHub.kind === 'pos_mandor';
    const cluster = !isMain ? STATION_CLUSTERS[activeMandorHub.clusterId] : null;
    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-sky-400/50 p-3.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/40">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-extrabold text-white">
              {isMain
                ? lang === 'id'
                  ? 'Pos Mandor Utama // Logistik'
                  : 'Main Foreman Booth // Logistics'
                : lang === 'id'
                  ? `Kios Terminal · ${cluster?.nameId}`
                  : `Terminal Kiosk · ${cluster?.nameEn}`}
            </h3>
            <p className="text-[11px] text-slate-300">
              {isMain
                ? lang === 'id'
                  ? 'Buka Interactive Production DAG Studio & Manajemen Armada Pekerja.'
                  : 'Open Interactive Production DAG Studio & Worker Fleet Manager.'
                : lang === 'id'
                  ? 'Lihat DAG Produksi, buffer IN/OUT, & upgrade stasiun klaster ini.'
                  : 'Inspect Production DAG, IN/OUT buffers, & upgrade stations in this cluster.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenWorkers(isMain ? 'all' : activeMandorHub.clusterId)}
          className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-sky-300 to-sky-500 px-3 py-2 text-xs font-black text-slate-950 shadow transition hover:from-sky-200 hover:to-sky-400 active:scale-95"
        >
          <Keycap />
          <Bot className="h-4 w-4" />
          <span>
            {lang === 'id'
              ? isMain
                ? 'Buka DAG Studio & Armada'
                : 'Buka DAG Klaster Ini'
              : isMain
                ? 'Open DAG Studio & Fleet'
                : 'Open Cluster DAG'}
          </span>
        </button>
      </section>
    );
  }

  // M1.4: 3D Worker Proximity [F] Interaction Card
  if (
    nearbyWorkerIdx !== null &&
    nearbyWorkerIdx !== undefined &&
    liveWorkers &&
    liveWorkers.alive[nearbyWorkerIdx] === 1
  ) {
    const wIdx = nearbyWorkerIdx;
    const wName = getWorkerDisplayName(wIdx);
    const fsm = liveWorkers.state[wIdx];
    const reason = liveWorkers.statusReason[wIdx];
    const stamina = Math.round(liveWorkers.stamina[wIdx]);
    const ppeLvl = liveWorkers.ppeLevel[wIdx];
    const vTier = liveWorkers.vehicleTier[wIdx] as WorkerVehicleTier;
    const vSpec = WORKER_VEHICLE_SPECS[vTier];
    const routeIdx = liveWorkers.assignedRouteIdx[wIdx];
    const route = routeIdx >= 0 ? liveRoutes?.[routeIdx] : undefined;
    const isFlat = fsm === WorkerStateCode.CART_FLAT_TIRE;
    const nextPpeCost = WORKER_PPE_COSTS[ppeLvl + 1];
    const nextVehicleCost =
      vTier === 0 ? 12_000 : vTier === 1 ? 35_000 : vTier === 2 ? 95_000 : vTier === 3 ? 210_000 : null;
    const reasonText =
      reason === WorkerStatusReason.WAITING_DEST_FULL
        ? lang === 'id'
          ? 'Menunggu ruang input tujuan'
          : 'Waiting for dest input space'
        : reason === WorkerStatusReason.WAITING_SOURCE_EMPTY
          ? lang === 'id'
            ? 'Menunggu stok sumber'
            : 'Waiting for source stock'
          : reason === WorkerStatusReason.NO_HAZMAT_PPE
            ? lang === 'id'
              ? 'Butuh APD Lv.3 (Hazmat) untuk ZONA 5!'
              : 'Needs PPE Lv.3 (Hazmat) for ZONE 5!'
            : reason === WorkerStatusReason.FLAT_TIRE
              ? lang === 'id'
                ? 'Ban Bocor! Perlu Tambal Ban'
                : 'Flat Tire! Needs Patch'
              : reason === WorkerStatusReason.RESTING
                ? lang === 'id'
                  ? 'Sedang istirahat pulihkan stamina'
                  : 'Resting to recover stamina'
                : reason === WorkerStatusReason.SLACKING
                  ? lang === 'id'
                    ? 'Lagi ngaso / ngelamun (Kasih Kopi!)'
                    : 'Slacking (Give Coffee!)'
                  : lang === 'id'
                    ? 'Aktif mengangkut logistik'
                    : 'Actively hauling logistics';

    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-emerald-400/50 p-3.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-400/40">
              <User className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-extrabold text-white">{wName}</h3>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  APD Lv.{ppeLvl}
                </span>
              </div>
              <p className="text-[11px] text-slate-300">{reasonText}</p>
            </div>
          </div>
          <span className="font-mono text-[11px] font-bold text-emerald-300">{stamina}% STA</span>
        </div>

        <div className="mt-2 rounded-xl border border-white/10 bg-slate-900/75 px-2.5 py-1.5 text-[11px] text-slate-200">
          <div className="flex items-center justify-between gap-2">
            <span>
              {lang === 'id' ? 'Kendaraan:' : 'Vehicle:'}{' '}
              <strong className="text-amber-300">
                Tier {vTier} ({vSpec.carryMaxKg} kg · {vSpec.speedMps} m/s)
              </strong>
            </span>
            <span className="font-mono text-[10px] text-sky-300">
              {route ? route.label : lang === 'id' ? 'Tanpa Rute' : 'Unassigned'}
            </span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {onGiveWorkerCoffee && (
            <button
              type="button"
              disabled={state.rupiah < 2500}
              onClick={() => onGiveWorkerCoffee(wIdx)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-amber-400 px-2.5 py-1.5 text-[11px] font-black text-slate-950 transition hover:bg-amber-300 disabled:opacity-40"
            >
              <Keycap />
              <Coffee className="h-3.5 w-3.5" />
              <span>{lang === 'id' ? 'Kasih Kopi (Rp 2.500)' : 'Give Coffee (Rp 2,500)'}</span>
            </button>
          )}
          {isFlat && onPatchWorkerTire && (
            <button
              type="button"
              onClick={() => onPatchWorkerTire(wIdx)}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-500 px-2.5 py-1.5 text-[11px] font-black text-white transition hover:bg-rose-400"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>{lang === 'id' ? 'Tambal Ban' : 'Patch Tire'}</span>
            </button>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {nextPpeCost !== undefined && onUpgradeWorkerPpe && (
            <button
              type="button"
              disabled={state.rupiah < nextPpeCost}
              onClick={() => onUpgradeWorkerPpe(wIdx)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1.5 text-[11px] font-bold text-emerald-200 transition hover:bg-emerald-500/30 disabled:opacity-40"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>
                {lang === 'id' ? `APD Lv.${ppeLvl + 1}` : `PPE Lv.${ppeLvl + 1}`} (
                {formatRupiah(nextPpeCost, lang)})
              </span>
            </button>
          )}
          {nextVehicleCost !== null && onUpgradeWorkerVehicle && (
            <button
              type="button"
              disabled={state.rupiah < nextVehicleCost}
              onClick={() => onUpgradeWorkerVehicle(wIdx)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-sky-400/40 bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/30 disabled:opacity-40"
            >
              <Truck className="h-3.5 w-3.5" />
              <span>
                {lang === 'id' ? 'Naik Kendaraan' : 'Upgrade Vehicle'} (
                {formatRupiah(nextVehicleCost, lang)})
              </span>
            </button>
          )}
        </div>

        {liveRoutes && liveRoutes.length > 0 && onChangeWorkerRoute && (
          <div className="mt-2 flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-400">
              {lang === 'id' ? 'Rute:' : 'Route:'}
            </span>
            <select
              value={routeIdx}
              onChange={(e) => onChangeWorkerRoute(wIdx, Number(e.target.value))}
              className="flex-1 rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[11px] text-white"
            >
              <option value={-1}>{lang === 'id' ? '— Pool Fleksibel —' : '— Flexible Pool —'}</option>
              {liveRoutes.map((r, rIdx) => (
                <option key={r.routeId} value={rIdx}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>
    );
  }

  // M1.3: Physical Pangkalan Ojek Fast Travel Card
  if (activeOjekStop && onUseOjekFastTravel) {
    const hasFreePass =
      (state.tools.pickup_truck ?? 0) > 0 || (state.tools.mini_dump_truck ?? 0) > 0;
    const feeRp = hasFreePass ? 0 : 2000;
    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-emerald-400/50 p-3.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/25 text-emerald-300">
              <MapPin className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white">
                {lang === 'id' ? activeOjekStop.nameId : activeOjekStop.nameEn}
              </h3>
              <p className="text-[11px] text-slate-300">
                {hasFreePass
                  ? lang === 'id'
                    ? 'Gratis Fast Travel (Pemilik Pick-up / Dump Truck)'
                    : 'Free Fast Travel (Pick-up / Dump Truck Owner)'
                  : lang === 'id'
                    ? 'Ojek Pangkalan Antar-Klaster · Rp 2.000 / trip'
                    : 'Inter-Cluster Ojek Fast Travel · Rp 2,000 / trip'}
              </p>
            </div>
          </div>
        </div>
        <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {OJEK_PANGKALAN_STOPS.filter((s) => s.id !== activeOjekStop.id).map((dest) => (
            <button
              key={dest.id}
              type="button"
              disabled={!hasFreePass && state.rupiah < feeRp}
              onClick={() => onUseOjekFastTravel(dest, feeRp)}
              className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-left text-[11px] font-bold text-emerald-100 transition hover:bg-emerald-500/30 disabled:opacity-40"
            >
              <span className="truncate">{lang === 'id' ? dest.nameId : dest.nameEn}</span>
              <span className="shrink-0 font-mono text-[10px] text-amber-300">
                {feeRp === 0 ? 'GRATIS' : 'Rp 2rb'}
              </span>
            </button>
          ))}
        </div>
      </section>
    );
  }

  // Emergency Drop Cargo pill when player is holding carriedCargo away from any port
  if (state.player.carriedCargo && onDropCargo && (!activePad || isToolRackPad(activePad) || activePad === 'warung_p3k')) {
    const cargo = state.player.carriedCargo;
    const mat = MATERIAL_BY_ID[cargo.materialId];
    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-sm -translate-x-1/2 rounded-2xl border border-amber-400/45 px-3 py-2.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-xs font-bold text-amber-200">
            {lang === 'id' ? 'Memanggul:' : 'Carrying:'}{' '}
            <span className="text-white">
              {mat ? (lang === 'id' ? mat.nameId : mat.nameEn) : cargo.materialId} ({cargo.kg.toFixed(1)} kg)
            </span>
          </div>
          <button
            type="button"
            onClick={onDropCargo}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-rose-500/85 px-2.5 py-1.5 text-[11px] font-black text-white transition hover:bg-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{lang === 'id' ? 'Turunkan Kargo' : 'Drop Cargo'}</span>
          </button>
        </div>
      </section>
    );
  }

  if (!activePad || isToolRackPad(activePad) || activePad === 'warung_p3k') return null;

  const dict = getTranslations(lang);

  // 0. Diegetic Waste Encyclopedia Podium
  if (activePad === 'book_podium') {
    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-sm -translate-x-1/2 rounded-3xl border border-amber-300/45 p-3 sm:bottom-5 sm:p-3.5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300 ring-1 ring-amber-300/40">
            <BookOpen className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className={`truncate text-sm font-extrabold leading-tight ${UI_THEME.textPrimary}`}>
              {dict.podiumPromptTitle}
            </h3>
            <p className={`truncate text-[11px] ${UI_THEME.textMuted}`}>
              {dict.podiumPromptSubtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenEncyclopedia?.()}
          className="mt-2.5 flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-amber-200/70 bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-2 text-xs font-extrabold text-slate-950 shadow-lg transition active:scale-95 hover:from-amber-200 hover:to-amber-400"
        >
          <Keycap />
          <BookOpen className="h-4 w-4 shrink-0" />
          <span>{dict.podiumPromptBtn}</span>
        </button>
      </section>
    );
  }

  // 1. Pos Bot Preview (Tier 2.5 Teaser)
  if (activePad === 'pos_bot_preview') {
    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-indigo-400/45 p-3.5 sm:bottom-5 ${UI_THEME.cardSurface}`}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-500/25 text-indigo-300 ring-1 ring-indigo-400/40">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold tracking-tight text-white">
                {dict.posBotTitle}
              </h3>
              <span className="rounded-full bg-indigo-500/30 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                {dict.posBotBadge}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">{dict.posBotDesc}</p>
            {onOpenWorkers && (
              <button
                type="button"
                onClick={() => onOpenWorkers()}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-black text-slate-950 shadow transition hover:bg-amber-300 active:scale-95"
              >
                <Bot className="h-3.5 w-3.5" />
                {lang === 'id' ? 'Buka Pos Pekerja & Rute' : 'Open Worker Hub & Routes'}
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  // 2. Lapak Loak Smart Selective Sell Tray
  if (activePad === 'lapak_loak') {
    const preview = computeLapakPreview(state);
    const totalSellableCount = preview.cleanCount + preview.dirtyCount;
    const totalSellableRp = preview.cleanRp + preview.dirtyRp;
    const hasWasher = state.machines.washer.level >= 1;
    const preferClean = hasWasher && preview.dirtyCount > 0 && preview.cleanCount > 0;

    return (
      <section
        className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-sky-400/45 p-3 sm:bottom-5 sm:p-3.5 ${UI_THEME.cardSurface}`}
      >
        {/* Header */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/40">
            <Scale className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-extrabold leading-tight text-white">{dict.lapakTitle}</h3>
            <p className="truncate text-[11px] text-slate-300">{dict.lapakSubtitle}</p>
          </div>
        </div>

        {/* Sell Physical Carried Cargo (F2 Offtaker Gate!) */}
        {state.player.carriedCargo && onSellCarriedCargo && (() => {
          const cargo = state.player.carriedCargo;
          const mat = MATERIAL_BY_ID[cargo.materialId];
          const surge =
            mat && state.clock?.dailySurgeGroup === mat.group ? state.clock.dailySurgeMultiplier : 1;
          const rp = mat ? Math.round(cargo.kg * mat.marketRpPerKg * surge) : 0;
          return (
            <button
              type="button"
              onClick={onSellCarriedCargo}
              className="mt-2.5 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 px-3 py-2 text-xs font-black text-slate-950 shadow-lg transition hover:from-amber-200 hover:to-amber-400 active:scale-95"
            >
              <Keycap />
              <Coins className="h-4 w-4" />
              <span>
                {lang === 'id'
                  ? `Jual Kargo ${mat?.nameId ?? cargo.materialId} (${cargo.kg.toFixed(1)} kg · ${formatRupiah(rp, lang)})`
                  : `Sell Cargo ${mat?.nameEn ?? cargo.materialId} (${cargo.kg.toFixed(1)} kg · ${formatRupiah(rp, lang)})`}
              </span>
            </button>
          );
        })()}

        {/* Sellable breakdown */}
        {totalSellableCount === 0 ? (
          <div className="mt-2.5 rounded-2xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs text-slate-300">
            {dict.lapakNothingToSell}
          </div>
        ) : (
          <div className="mt-2.5 flex flex-col gap-2">
            {/* Compact Clean vs Dirty strip */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-xl border border-emerald-400/25 bg-emerald-950/40 px-2.5 py-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  {dict.lapakCleanPreview}
                </div>
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-xs font-extrabold text-white sm:text-sm">
                    {formatRupiah(preview.cleanRp, lang)}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-200/80">
                    ×{preview.cleanCount}
                  </span>
                </div>
              </div>

              <div
                className={`rounded-xl border px-2.5 py-1.5 ${
                  preview.dirtyCount > 0
                    ? 'border-amber-400/40 bg-amber-950/45'
                    : 'border-white/10 bg-slate-900/50 opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  <span>{dict.lapakDirtyPreview}</span>
                  {preview.dirtyCount > 0 && (
                    <span className="rounded bg-rose-500/80 px-1 py-0.2 text-[9px] font-extrabold text-white">
                      {dict.lapakDirtyPenaltyBadge}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-xs font-extrabold text-amber-200 sm:text-sm">
                    {formatRupiah(preview.dirtyRp, lang)}
                  </span>
                  <span className="font-mono text-[10px] text-amber-200/80">
                    ×{preview.dirtyCount}
                  </span>
                </div>
              </div>
            </div>

            {/* Primary 1-tap / [F] Sell Buttons */}
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={preview.cleanCount === 0}
                onClick={() => onDispatch({ type: 'SELL_AT_LOAK', mode: 'clean_only' })}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-extrabold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
                  preferClean
                    ? 'border border-emerald-300/70 bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-lg ring-1 ring-emerald-300/40'
                    : 'border border-emerald-400/40 bg-emerald-600/85 text-white hover:bg-emerald-500'
                }`}
              >
                {preferClean && <Keycap />}
                <PackageCheck className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {dict.lapakSellCleanBtn} (+{formatRupiah(preview.cleanRp, lang)})
                </span>
              </button>

              <button
                type="button"
                disabled={totalSellableCount === 0}
                onClick={() => onDispatch({ type: 'SELL_AT_LOAK', mode: 'all' })}
                className={`flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-extrabold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
                  !preferClean
                    ? 'border border-amber-300/70 bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 shadow-lg'
                    : 'border border-amber-400/35 bg-slate-900/90 text-amber-200 hover:bg-slate-800'
                }`}
              >
                {!preferClean && <Keycap />}
                <Coins className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {dict.lapakSellAllBtn} (+{formatRupiah(totalSellableRp, lang)})
                </span>
              </button>
            </div>

            {/* Quick per-group sell pills */}
            {preview.byGroup.length > 1 && (
              <div className="flex flex-wrap items-center gap-1">
                {preview.byGroup.map((g) => (
                  <button
                    key={g.group}
                    type="button"
                    onClick={() =>
                      onDispatch({ type: 'SELL_AT_LOAK', mode: 'group', group: g.group })
                    }
                    className="cursor-pointer rounded-xl border border-white/15 bg-slate-900/85 px-2 py-1 text-[10px] font-bold text-slate-100 transition active:scale-95 hover:border-sky-300/60 hover:bg-slate-800"
                  >
                    {dict.lapakSellGroupPrefix} {formatGroupShort(lang, g.group)} (+
                    {formatRupiah(g.rp, lang)})
                  </button>
                ))}
              </div>
            )}

            {preview.dirtyCount > 0 && (
              <p className="text-[10px] text-amber-200/85">{dict.lapakWasherTip}</p>
            )}
          </div>
        )}

        {/* Refusal hint for non-recyclables */}
        {preview.rejectedCount > 0 && (
          <div className="mt-2 flex items-start gap-1.5 rounded-xl border border-orange-400/30 bg-orange-950/45 px-2.5 py-1.5 text-[11px] text-orange-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-400" />
            <span>{dict.lapakRejectedHint.replace('{count}', String(preview.rejectedCount))}</span>
          </div>
        )}
      </section>
    );
  }

  // Legacy 5-machine pads were unified into 27-station StationCompoundsManager in Phase F0/M1.1
  return null;
}
