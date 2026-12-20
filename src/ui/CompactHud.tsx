import { useEffect, useState } from 'react';
import {
  BookOpen,
  Coins,
  Crosshair,
  Flame,
  Moon,
  Mountain,
  RotateCcw,
  Sun,
  Sunrise,
  Sunset,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DEFAULT_WORLD_TUNING } from '../sim/config/gameConfig';
import type { GameState, Language, QualityPreset } from '../sim/types';
import {
  formatCountdown,
  formatRupiah,
  formatWeight,
  getTranslations,
} from '../i18n';
import { UI_THEME } from './theme';

function formatTruckCountdown(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  if (clamped >= 3600) {
    const hh = Math.floor(clamped / 3600);
    const mm = Math.floor((clamped % 3600) / 60);
    const ss = clamped % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return formatCountdown(clamped);
}

export interface CompassTarget {
  label: string;
  x: number;
  z: number;
  colorClass: string;
  urgent?: boolean;
}

export interface CompactHudProps {
  state: GameState;
  lang: Language;
  quality: QualityPreset;
  muted: boolean;
  pileObjectCount?: number;
  compassTargets?: readonly CompassTarget[];
  onToggleLang: () => void;
  onCycleQuality: () => void;
  onToggleMute: () => void;
  onRecenter: () => void;
  onOpenEncyclopedia: () => void;
  onResetSave: () => void;
}

export function CompactHud({
  state,
  lang,
  quality,
  muted,
  pileObjectCount,
  compassTargets,
  onToggleLang,
  onCycleQuality,
  onToggleMute,
  onRecenter,
  onOpenEncyclopedia,
  onResetSave,
}: CompactHudProps) {
  const dict = getTranslations(lang);
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => setConfirmingReset(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const truckDumping = state.truck.activeAnimationSec > 0;
  const clock = state.clock;
  const normalizedHours = clock ? ((clock.timeOfDayHours % 24) + 24) % 24 : 8;
  const clockTotalMinutes = Math.floor(normalizedHours * 60);
  const clockHh = Math.floor(clockTotalMinutes / 60) % 24;
  const clockMm = clockTotalMinutes % 60;
  const formattedClock = `${String(clockHh).padStart(2, '0')}:${String(clockMm).padStart(2, '0')}`;
  const isNight = normalizedHours >= 19 || normalizedHours < 5;
  const baseDaySec = DEFAULT_WORLD_TUNING.baseDayDurationSec ?? 86400;
  const daySpeedMult =
    clock && clock.currentDayDurationSec > 0 ? baseDaySec / clock.currentDayDurationSec : 1;
  const hasMarketSurge = Boolean(clock && clock.dailySurgeMultiplier > 1);
  const surgePct = clock ? Math.round((clock.dailySurgeMultiplier - 1) * 100) : 0;

  const renderClockIcon = () => {
    if (normalizedHours >= 5 && normalizedHours < 7) {
      return <Sunrise className="h-3.5 w-3.5 shrink-0 text-amber-300" />;
    }
    if (normalizedHours >= 7 && normalizedHours < 17) {
      return <Sun className="h-3.5 w-3.5 shrink-0 text-yellow-300" />;
    }
    if (normalizedHours >= 17 && normalizedHours < 19) {
      return <Sunset className="h-3.5 w-3.5 shrink-0 text-orange-400" />;
    }
    return <Moon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />;
  };

  const handleResetClick = () => {
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    setConfirmingReset(false);
    onResetSave();
  };

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2.5 sm:p-3">
      {/* Top-Left: ONE sleek translucent pill */}
      <div
        className={`pointer-events-auto flex max-w-[calc(100%-218px)] flex-wrap items-center gap-x-2.5 gap-y-1 rounded-2xl px-3 py-1.5 sm:max-w-none sm:flex-nowrap sm:rounded-full sm:px-3.5 ${UI_THEME.pillSurface}`}
      >
        {/* Rupiah */}
        <div className="flex items-center gap-1.5">
          <Coins className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className={`font-mono text-xs font-extrabold tabular-nums sm:text-sm ${UI_THEME.accentMoney}`}>
            {formatRupiah(state.rupiah, lang)}
          </span>
        </div>

        <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

        {/* Total Olah */}
        <div className="flex items-baseline gap-1 text-[11px] sm:text-xs">
          <span className="font-semibold text-slate-400">{dict.compactClearedShort}</span>
          <span className={`font-mono font-bold tabular-nums ${UI_THEME.accentSuccess}`}>
            {formatWeight(state.totalClearedKg, lang)}
          </span>
        </div>

        <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

        {/* Sisa Tumpukan Nyata (Real Tonnage + Real Object Count) */}
        <div className="flex items-center gap-1 text-[11px] sm:text-xs">
          <Mountain className="h-3 w-3 shrink-0 text-orange-300/90" />
          <span className="font-mono font-semibold tabular-nums text-slate-200">
            {formatWeight(state.mountainRemainingKg, lang)}
          </span>
          {typeof pileObjectCount === 'number' && (
            <span className="hidden font-mono text-[10px] tabular-nums text-slate-400 md:inline">
              ({pileObjectCount.toLocaleString()} obj)
            </span>
          )}
        </div>

        {/* 24-Hour Day-Night Clock + Progression Speed */}
        {clock && (
          <>
            <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />
            <div
              className="flex items-center gap-1 text-[11px] sm:text-xs"
              title={`${dict.dayShort} ${clock.dayNumber} · ${formattedClock}${
                isNight ? ` · ${dict.nightShiftHint}` : ''
              } (×${daySpeedMult.toFixed(1)})`}
            >
              {renderClockIcon()}
              <span className="font-mono font-bold tabular-nums text-slate-100">
                {dict.dayShort} {clock.dayNumber} · {formattedClock}
              </span>
              {daySpeedMult >= 1.1 && (
                <span className="hidden font-mono text-[10px] font-bold tabular-nums text-sky-300/90 lg:inline">
                  ×{daySpeedMult.toFixed(1)}
                </span>
              )}
              {isNight && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.9)]"
                  aria-label={dict.nightShiftHint}
                />
              )}
            </div>
          </>
        )}

        {/* Daily Market Surge Pill */}
        {clock && hasMarketSurge && (
          <span
            className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500/25 to-rose-500/25 px-2 py-0.5 font-mono text-[10px] font-extrabold tabular-nums text-amber-200 ring-1 ring-amber-400/40"
            title={`${dict.marketSurgeBadge}: ${dict.groupShort[clock.dailySurgeGroup]} +${surgePct}%`}
          >
            <Flame className="h-3 w-3 shrink-0 text-amber-400" />
            <span>
              {lang === 'id' ? 'Grup' : 'Group'} {clock.dailySurgeGroup} +{surgePct}%
            </span>
          </span>
        )}

        {/* Tiny Orange Truck Countdown Badge */}
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold tabular-nums ${
            truckDumping
              ? 'animate-pulse bg-orange-500 text-white shadow-sm shadow-orange-500/50'
              : 'bg-orange-500/20 text-orange-200 ring-1 ring-orange-400/30'
          }`}
          title={dict.truckInLabel}
        >
          <Truck className="h-3 w-3 shrink-0" />
          <span>{truckDumping ? '!' : formatTruckCountdown(state.truck.countdownSec)}</span>
        </span>
      </div>

      {/* Top-Right: Minimal compact icon-only pills */}
      <div className="pointer-events-auto flex shrink-0 items-center gap-1">
        {/* Portable Pocket-Book Encyclopedia Button [B] */}
        <button
          type="button"
          onClick={onOpenEncyclopedia}
          className={`flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full px-2 text-amber-200 ${UI_THEME.pillButton}`}
          aria-label={dict.encyclopediaBtnTitle}
          title={dict.encyclopediaBtnTitle}
        >
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <kbd className="hidden font-mono text-[10px] font-black text-amber-200/90 sm:inline">
            B
          </kbd>
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          className={`flex h-8 min-w-[34px] cursor-pointer items-center justify-center rounded-full px-2 font-mono text-[11px] font-extrabold text-sky-200 ${UI_THEME.pillButton}`}
          aria-label="Toggle Language"
          title="ID / EN"
        >
          {lang.toUpperCase()}
        </button>

        <button
          type="button"
          onClick={onCycleQuality}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full font-mono text-[11px] font-extrabold text-amber-200 ${UI_THEME.pillButton}`}
          aria-label={`${dict.qualityLabel}: ${dict.quality[quality]}`}
          title={`${dict.qualityLabel}: ${dict.quality[quality]}`}
        >
          {dict.qualityShort[quality]}
        </button>

        <button
          type="button"
          onClick={onToggleMute}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white ${UI_THEME.pillButton}`}
          aria-label={muted ? dict.unmuteAudio : dict.muteAudio}
          title={muted ? dict.unmuteAudio : dict.muteAudio}
        >
          {muted ? (
            <VolumeX className="h-3.5 w-3.5 text-rose-300" />
          ) : (
            <Volume2 className={`h-3.5 w-3.5 ${UI_THEME.accentSuccess}`} />
          )}
        </button>

        <button
          type="button"
          onClick={onRecenter}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-sky-300 ${UI_THEME.pillButton}`}
          aria-label={dict.recenterCamera}
          title={dict.recenterCamera}
        >
          <Crosshair className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleResetClick}
          className={`flex h-8 cursor-pointer items-center justify-center gap-1 rounded-full px-2 text-[11px] font-bold transition active:scale-95 ${
            confirmingReset
              ? 'border border-rose-400 bg-rose-600/90 text-white shadow backdrop-blur-md'
              : `w-8 px-0 text-slate-300 ${UI_THEME.pillButton}`
          }`}
          aria-label={confirmingReset ? dict.confirmReset : dict.resetSave}
          title={confirmingReset ? dict.confirmReset : dict.resetSave}
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          {confirmingReset && <span className="pr-0.5 text-[10px]">{dict.resetSave}?</span>}
        </button>
      </div>

      {/* Compact Compass / Landmark Radar Strip (F0e) */}
      {compassTargets && compassTargets.length > 0 && (
        <div
          className={`pointer-events-none fixed top-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold sm:top-12 ${UI_THEME.pillSurface}`}
        >
          {compassTargets.map((t) => {
            const dx = t.x - state.player.x;
            const dz = t.z - state.player.z;
            const dist = Math.round(Math.hypot(dx, dz));
            const arrow =
              Math.abs(dx) > Math.abs(dz)
                ? dx > 0
                  ? '→'
                  : '←'
                : dz > 0
                  ? '↓'
                  : '↑';
            return (
              <span
                key={t.label}
                className={`inline-flex items-center gap-1 whitespace-nowrap ${t.colorClass} ${
                  t.urgent ? 'animate-pulse font-black' : ''
                }`}
              >
                <span className="font-mono text-[11px]">{arrow}</span>
                <span>{t.label}</span>
                <span className="font-mono opacity-80">{dist}m</span>
              </span>
            );
          })}
        </div>
      )}
    </header>
  );
}
