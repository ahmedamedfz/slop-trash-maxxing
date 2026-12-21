import { useState } from 'react';
import {
  Bug,
  Coins,
  FastForward,
  Lock,
  MapPin,
  Package,
  ShieldCheck,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { STATION_CLUSTERS } from '../sim/config/stationCatalog';
import { POS_MANDOR_BOOTH_DEF } from '../sim/ecs/productionDag';
import { UI_THEME } from './theme';

export interface DebugOverlayProps {
  open: boolean;
  unlimitedMoney: boolean;
  moveSpeedMult: number;
  simSpeedMult: number;
  onClose: () => void;
  onLockDebug: () => void;
  onToggleUnlimitedMoney: () => void;
  onAddMoney: (amountRp: number) => void;
  onSetMoveSpeedMult: (mult: number) => void;
  onSetSimSpeedMult: (mult: number) => void;
  onUnlockAllStations: () => void;
  onGiveAllGear: () => void;
  onRestoreVitals: () => void;
  onToggleTestBale: () => void;
  onTeleport: (x: number, z: number) => void;
  hasCarriedCargo: boolean;
}

const SPEED_OPTIONS = [1, 2, 4, 8] as const;
const SIM_SPEED_OPTIONS = [1, 4, 10] as const;

const TELEPORTS: ReadonlyArray<{ label: string; x: number; z: number }> = [
  { label: 'ZONA 1', x: -452, z: -32 },
  { label: 'Pos Mandor', x: POS_MANDOR_BOOTH_DEF.x - 2, z: POS_MANDOR_BOOTH_DEF.z },
  { label: 'Lapak', x: -502, z: 54 },
  { label: 'Singgah', x: -476, z: 52 },
  { label: 'Warung', x: -514, z: 22 },
  { label: 'C1 Organik', x: STATION_CLUSTERS.organic_biofuel.centerX + 8, z: STATION_CLUSTERS.organic_biofuel.centerZ },
  { label: 'C2 Plastik', x: STATION_CLUSTERS.plastic_upcycling.centerX + 8, z: STATION_CLUSTERS.plastic_upcycling.centerZ },
  { label: 'C3 Kertas', x: STATION_CLUSTERS.paper_textile.centerX + 6, z: STATION_CLUSTERS.paper_textile.centerZ },
  { label: 'C4 Logam', x: STATION_CLUSTERS.metal_glass.centerX + 6, z: STATION_CLUSTERS.metal_glass.centerZ },
  { label: 'C5 B3', x: STATION_CLUSTERS.hazmat_ewaste.centerX + 6, z: STATION_CLUSTERS.hazmat_ewaste.centerZ },
  { label: 'C6 Lab Hijau', x: STATION_CLUSTERS.green_tech_lab.centerX + 6, z: STATION_CLUSTERS.green_tech_lab.centerZ },
  { label: 'Staging', x: -414, z: 314 },
];

export function DebugOverlay({
  open,
  unlimitedMoney,
  moveSpeedMult,
  simSpeedMult,
  onClose,
  onLockDebug,
  onToggleUnlimitedMoney,
  onAddMoney,
  onSetMoveSpeedMult,
  onSetSimSpeedMult,
  onUnlockAllStations,
  onGiveAllGear,
  onRestoreVitals,
  onToggleTestBale,
  onTeleport,
  hasCarriedCargo,
}: DebugOverlayProps) {
  const [minimized, setMinimized] = useState(false);

  if (!open) return null;

  if (minimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimized(false)}
        className="pointer-events-auto fixed top-28 left-3 z-50 inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/60 bg-slate-950/90 px-3 py-1 text-[11px] font-black text-fuchsia-200 shadow-lg backdrop-blur-md"
      >
        <Bug className="h-3.5 w-3.5 text-fuchsia-400" />
        <span>DEBUG</span>
      </button>
    );
  }

  return (
    <aside
      className={`pointer-events-auto fixed top-28 left-3 z-50 w-72 max-h-[72vh] overflow-y-auto rounded-2xl border border-fuchsia-400/50 p-3 shadow-2xl ${UI_THEME.cardSurface}`}
    >
      <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
        <div className="flex items-center gap-1.5 text-xs font-black text-fuchsia-300">
          <Bug className="h-4 w-4" />
          <span>DEBUG MODE</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="rounded px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:bg-white/10"
          >
            _
          </button>
          <button
            type="button"
            onClick={onLockDebug}
            title="Lock Debug Mode"
            className="rounded p-1 text-amber-300 hover:bg-white/10"
          >
            <Lock className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-300 hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2.5 text-[11px]">
        {/* Money */}
        <div className="space-y-1">
          <div className="flex items-center gap-1 font-bold text-amber-300">
            <Coins className="h-3.5 w-3.5" />
            <span>Economy</span>
          </div>
          <button
            type="button"
            onClick={onToggleUnlimitedMoney}
            className={`w-full rounded-lg px-2 py-1 font-black transition ${
              unlimitedMoney
                ? 'bg-amber-400 text-slate-950'
                : 'bg-white/10 text-amber-200 hover:bg-white/20'
            }`}
          >
            Unlimited Money: {unlimitedMoney ? 'ON' : 'OFF'}
          </button>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => onAddMoney(1_000_000)}
              className="rounded-lg bg-white/10 py-1 font-mono font-bold text-white hover:bg-white/20"
            >
              +Rp 1M
            </button>
            <button
              type="button"
              onClick={() => onAddMoney(10_000_000)}
              className="rounded-lg bg-white/10 py-1 font-mono font-bold text-white hover:bg-white/20"
            >
              +Rp 10M
            </button>
          </div>
        </div>

        {/* Speed */}
        <div className="space-y-1">
          <div className="flex items-center gap-1 font-bold text-sky-300">
            <FastForward className="h-3.5 w-3.5" />
            <span>Walk Speed</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {SPEED_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onSetMoveSpeedMult(m)}
                className={`rounded-lg py-1 font-mono font-black ${
                  moveSpeedMult === m
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                {m}×
              </button>
            ))}
          </div>
        </div>

        {/* Sim Time Speed */}
        <div className="space-y-1">
          <div className="flex items-center gap-1 font-bold text-emerald-300">
            <Zap className="h-3.5 w-3.5" />
            <span>Sim Speed</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {SIM_SPEED_OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onSetSimSpeedMult(m)}
                className={`rounded-lg py-1 font-mono font-black ${
                  simSpeedMult === m
                    ? 'bg-emerald-400 text-slate-950'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                {m}×
              </button>
            ))}
          </div>
        </div>

        {/* Unlocks & Gear */}
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            onClick={onUnlockAllStations}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500/25 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/35"
          >
            <Unlock className="h-3 w-3" />
            27 Stations
          </button>
          <button
            type="button"
            onClick={onGiveAllGear}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-500/25 py-1.5 font-bold text-indigo-200 hover:bg-indigo-500/35"
          >
            <ShieldCheck className="h-3 w-3" />
            All Gear
          </button>
          <button
            type="button"
            onClick={onRestoreVitals}
            className="rounded-lg bg-white/10 py-1.5 font-bold text-white hover:bg-white/20"
          >
            Heal + Env 100
          </button>
          <button
            type="button"
            onClick={onToggleTestBale}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-orange-500/25 py-1.5 font-bold text-orange-200 hover:bg-orange-500/35"
          >
            <Package className="h-3 w-3" />
            {hasCarriedCargo ? 'Drop Cargo' : '25kg Bale'}
          </button>
        </div>

        {/* Quick Teleport */}
        <div className="space-y-1">
          <div className="flex items-center gap-1 font-bold text-fuchsia-300">
            <MapPin className="h-3.5 w-3.5" />
            <span>Teleport</span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {TELEPORTS.map((tp) => (
              <button
                key={tp.label}
                type="button"
                onClick={() => onTeleport(tp.x, tp.z)}
                className="rounded-lg bg-white/10 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/20"
              >
                {tp.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
