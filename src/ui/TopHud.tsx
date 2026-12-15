import { useEffect, useState } from 'react';
import {
  Coins,
  Crosshair,
  Globe,
  Mountain,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Truck,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { GameState, Language, QualityPreset } from '../sim/types';
import {
  formatCountdown,
  formatMountainTons,
  formatPercentOfMountain,
  formatQuality,
  formatRateKgPerMin,
  formatRupiah,
  formatWeight,
  getTranslations,
} from '../i18n';

export interface TopHudProps {
  state: GameState;
  lang: Language;
  netRateKgPerMin: number;
  playerKgPerMin: number;
  inflowKgPerMin: number;
  quality: QualityPreset;
  muted: boolean;
  drawCalls?: number;
  onToggleLang: () => void;
  onCycleQuality: () => void;
  onToggleMute: () => void;
  onOpenShop: () => void;
  onRecenter: () => void;
  onResetSave: () => void;
}

export function TopHud({
  state,
  lang,
  netRateKgPerMin,
  playerKgPerMin,
  inflowKgPerMin,
  quality,
  muted,
  drawCalls,
  onToggleLang,
  onCycleQuality,
  onToggleMute,
  onOpenShop,
  onRecenter,
  onResetSave,
}: TopHudProps) {
  const dict = getTranslations(lang);
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!confirmingReset) return;
    const timer = window.setTimeout(() => setConfirmingReset(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmingReset]);

  const staminaPct =
    state.player.maxStamina > 0
      ? Math.max(0, Math.min(100, (state.player.stamina / state.player.maxStamina) * 100))
      : 100;
  const isExhausted = state.player.exhaustedTimerSec > 0;
  const isLowStamina = !isExhausted && staminaPct < 30;
  const isNetPositive = netRateKgPerMin >= 0;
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
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col gap-2 p-2 sm:p-3">
      {/* Row 1: Rupiah + Shop CTA | Utility Pills */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* Left: Rupiah & Shop CTA */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-2xl border border-amber-300/35 bg-slate-900/80 px-3 py-1.5 text-white shadow-lg backdrop-blur-md sm:px-4 sm:py-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-400/20 text-amber-300 sm:h-8 sm:w-8">
              <Coins className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
            <div className="leading-tight">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">
                {dict.rupiahLabel}
              </div>
              <div className="font-mono text-base font-extrabold tabular-nums text-amber-300 sm:text-lg">
                {formatRupiah(state.rupiah, lang)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenShop}
            className="flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-2xl border border-emerald-300/50 bg-gradient-to-b from-emerald-500 to-emerald-600 px-3.5 py-2 text-xs font-extrabold tracking-wide text-white shadow-lg shadow-emerald-950/40 transition active:scale-95 hover:from-emerald-400 hover:to-emerald-500 sm:px-4 sm:text-sm"
          >
            <ShoppingBag className="h-4 w-4 shrink-0" />
            <span>{dict.shop}</span>
          </button>
        </div>

        {/* Right: Compact Utility Pills */}
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          {drawCalls !== undefined && (
            <div
              className="hidden items-center gap-1 rounded-xl border border-white/15 bg-slate-900/70 px-2 py-1.5 font-mono text-[11px] font-semibold text-sky-200 backdrop-blur-md sm:flex"
              title="Three.js Draw Calls"
            >
              <span>{dict.drawCallsLabel}:</span>
              <span className={drawCalls >= 80 ? 'text-rose-400' : 'text-emerald-300'}>
                {drawCalls}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleLang}
            className="flex min-h-[36px] cursor-pointer items-center gap-1 rounded-xl border border-white/20 bg-slate-900/75 px-2.5 py-1.5 text-xs font-bold text-white shadow backdrop-blur-md transition active:scale-95 hover:bg-slate-800/90"
            aria-label="Toggle Language"
          >
            <Globe className="h-3.5 w-3.5 text-sky-300" />
            <span>{lang.toUpperCase()}</span>
          </button>

          <button
            type="button"
            onClick={onCycleQuality}
            className="flex min-h-[36px] cursor-pointer items-center gap-1 rounded-xl border border-white/20 bg-slate-900/75 px-2.5 py-1.5 text-xs font-bold text-white shadow backdrop-blur-md transition active:scale-95 hover:bg-slate-800/90"
            aria-label={dict.qualityLabel}
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-300" />
            <span>{formatQuality(lang, quality)}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            className="flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-slate-900/75 p-2 text-white shadow backdrop-blur-md transition active:scale-95 hover:bg-slate-800/90"
            aria-label={muted ? dict.unmuteAudio : dict.muteAudio}
            title={muted ? dict.unmuteAudio : dict.muteAudio}
          >
            {muted ? (
              <VolumeX className="h-4 w-4 text-rose-300" />
            ) : (
              <Volume2 className="h-4 w-4 text-emerald-300" />
            )}
          </button>

          <button
            type="button"
            onClick={onRecenter}
            className="flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-slate-900/75 p-2 text-white shadow backdrop-blur-md transition active:scale-95 hover:bg-slate-800/90"
            aria-label={dict.recenterCamera}
            title={dict.recenterCamera}
          >
            <Crosshair className="h-4 w-4 text-sky-300" />
          </button>

          <button
            type="button"
            onClick={handleResetClick}
            className={`flex min-h-[36px] cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold shadow backdrop-blur-md transition active:scale-95 ${
              confirmingReset
                ? 'border-rose-400 bg-rose-600/90 text-white'
                : 'border-white/20 bg-slate-900/75 text-slate-200 hover:bg-slate-800/90'
            }`}
            aria-label={dict.resetSave}
            title={dict.resetSave}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {confirmingReset && <span>{dict.confirmReset}</span>}
          </button>
        </div>
      </div>

      {/* Row 2: Anti-Frustration 3-Card Metric Split + Stamina */}
      <div className="flex flex-wrap items-stretch gap-1.5 sm:gap-2">
        {/* Metric 1: Total Kamu Olah (Monotonic) */}
        <div className="pointer-events-auto flex min-w-[138px] flex-1 flex-col justify-between rounded-2xl border border-emerald-400/30 bg-slate-900/75 px-3 py-1.5 text-white shadow-md backdrop-blur-md sm:max-w-[230px]">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90">
            {dict.totalClearedLabel}
          </div>
          <div className="font-mono text-sm font-extrabold tabular-nums text-emerald-300 sm:text-base">
            {formatWeight(state.totalClearedKg, lang)}
          </div>
          <div className="font-mono text-[10px] text-slate-300/90">
            {formatPercentOfMountain(state.totalClearedKg)} {dict.ofMountainSuffix}
          </div>
        </div>

        {/* Metric 2: Sisa Gunung (~55M+ tons) */}
        <div className="pointer-events-auto flex min-w-[148px] flex-1 flex-col justify-between rounded-2xl border border-orange-300/25 bg-slate-900/75 px-3 py-1.5 text-white shadow-md backdrop-blur-md sm:max-w-[240px]">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-orange-200/90">
            <Mountain className="h-3 w-3 text-orange-400" />
            <span>{dict.mountainRemainingLabel}</span>
          </div>
          <div className="font-mono text-sm font-extrabold tabular-nums text-white sm:text-base">
            {formatMountainTons(state.mountainRemainingKg, lang)}
          </div>
          <div className="text-[10px] text-slate-300/80">
            TPA Bantar Gebang · Zona 1
          </div>
        </div>

        {/* Metric 3: Laju Net TPA + Truck Countdown */}
        <div className="pointer-events-auto flex min-w-[175px] flex-1 flex-col justify-between rounded-2xl border border-white/15 bg-slate-900/75 px-3 py-1.5 text-white shadow-md backdrop-blur-md sm:max-w-[280px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
              {dict.netRateLabel}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                truckDumping
                  ? 'animate-pulse bg-orange-500 text-white'
                  : 'bg-orange-500/25 text-orange-200'
              }`}
            >
              <Truck className="h-3 w-3" />
              {truckDumping
                ? dict.truckDumpingNow
                : `${dict.truckInLabel} ${formatCountdown(state.truck.countdownSec)}`}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div
              className={`flex items-center gap-1 font-mono text-sm font-extrabold tabular-nums sm:text-base ${
                isNetPositive ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {isNetPositive ? (
                <TrendingUp className="h-4 w-4 shrink-0" />
              ) : (
                <TrendingDown className="h-4 w-4 shrink-0" />
              )}
              <span>{formatRateKgPerMin(netRateKgPerMin, lang)}</span>
            </div>
            <div className="hidden font-mono text-[10px] text-slate-300/80 md:block">
              +{formatWeight(playerKgPerMin, lang)} / -{formatWeight(inflowKgPerMin, lang)}
            </div>
          </div>
        </div>

        {/* Compact Stamina Pill */}
        <div
          className={`pointer-events-auto flex min-w-[128px] flex-col justify-center rounded-2xl border px-3 py-1.5 text-white shadow-md backdrop-blur-md sm:w-[170px] ${
            isExhausted
              ? 'animate-pulse border-rose-400 bg-rose-950/85'
              : isLowStamina
                ? 'border-amber-400/70 bg-amber-950/80'
                : 'border-white/15 bg-slate-900/75'
          }`}
        >
          <div className="mb-1 flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider">
            <span className="flex items-center gap-1 text-slate-200">
              <Zap
                className={`h-3 w-3 ${
                  isExhausted
                    ? 'text-rose-400'
                    : isLowStamina
                      ? 'text-amber-300'
                      : 'text-lime-300'
                }`}
              />
              {dict.staminaLabel}
            </span>
            <span
              className={`font-mono ${
                isExhausted
                  ? 'text-rose-300'
                  : isLowStamina
                    ? 'text-amber-300'
                    : 'text-lime-200'
              }`}
            >
              {isExhausted ? dict.exhaustedBadge : `${Math.round(staminaPct)}%`}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/90">
            <div
              className={`h-full rounded-full transition-all duration-150 ${
                isExhausted
                  ? 'bg-rose-500'
                  : isLowStamina
                    ? 'bg-amber-400'
                    : 'bg-gradient-to-r from-lime-400 to-emerald-400'
              }`}
              style={{ width: `${staminaPct}%` }}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
