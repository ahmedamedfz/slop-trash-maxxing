import { useEffect, useState } from 'react';
import {
  BookOpen,
  Coins,
  Crosshair,
  Mountain,
  RotateCcw,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { GameState, Language, QualityPreset } from '../sim/types';
import {
  formatCountdown,
  formatRupiah,
  formatWeight,
  getTranslations,
} from '../i18n';
import { UI_THEME } from './theme';

export interface CompactHudProps {
  state: GameState;
  lang: Language;
  quality: QualityPreset;
  muted: boolean;
  pileObjectCount?: number;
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
          <span>{truckDumping ? '!' : formatCountdown(state.truck.countdownSec)}</span>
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
    </header>
  );
}
