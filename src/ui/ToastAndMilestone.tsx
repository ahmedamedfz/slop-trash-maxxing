import { useEffect } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Info,
  Sparkles,
  Trophy,
  Truck,
} from 'lucide-react';
import type { MilestoneDef } from '../sim/config/upgrades';
import type { Language } from '../sim/types';
import { formatWeight, getTranslations } from '../i18n';

export interface GameToast {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warn' | 'truck';
}

export interface ToastAndMilestoneProps {
  toasts: GameToast[];
  activeMilestone: MilestoneDef | null;
  lang: Language;
  onDismissMilestone: () => void;
}

const TONE_STYLES: Record<GameToast['tone'], string> = {
  info: 'border-sky-400/40 bg-slate-900/85 text-sky-100',
  success: 'border-emerald-400/50 bg-emerald-950/90 text-emerald-100',
  warn: 'border-amber-400/55 bg-amber-950/90 text-amber-100',
  truck: 'border-orange-400/70 bg-orange-950/92 text-orange-100',
};

function ToastIcon({ tone }: { tone: GameToast['tone'] }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />;
    case 'warn':
      return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />;
    case 'truck':
      return <Truck className="h-4 w-4 shrink-0 text-orange-400" />;
    default:
      return <Info className="h-4 w-4 shrink-0 text-sky-400" />;
  }
}

export function ToastAndMilestone({
  toasts,
  activeMilestone,
  lang,
  onDismissMilestone,
}: ToastAndMilestoneProps) {
  const dict = getTranslations(lang);

  useEffect(() => {
    if (!activeMilestone) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        onDismissMilestone();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMilestone, onDismissMilestone]);

  return (
    <>
      {/* Non-blocking Floating Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-24 z-40 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 flex-col items-center gap-1.5 sm:top-24"
        >
          {toasts.slice(-4).map((toast) => (
            <div
              key={toast.id}
              className={`flex w-full items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-bold shadow-lg backdrop-blur-md transition-all ${TONE_STYLES[toast.tone]}`}
            >
              <ToastIcon tone={toast.tone} />
              <span className="leading-snug">{toast.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Celebratory Milestone Modal */}
      {activeMilestone && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'id' ? activeMilestone.titleId : activeMilestone.titleEn}
        >
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-amber-300/45 bg-slate-900 text-white shadow-2xl">
            {/* Celebration Header */}
            <div className="relative bg-gradient-to-br from-amber-500/30 via-orange-500/20 to-emerald-500/20 px-6 pb-5 pt-6 text-center">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/25 text-amber-300 ring-2 ring-amber-300/50 shadow-lg">
                <Trophy className="h-8 w-8" />
              </div>
              <div className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-amber-200">
                <Sparkles className="h-3 w-3" />
                <span>
                  {dict.milestoneBadge} · {formatWeight(activeMilestone.kg, lang)}
                </span>
              </div>
              <h2 className="mt-2 text-xl font-black tracking-tight text-white">
                {lang === 'id' ? activeMilestone.titleId : activeMilestone.titleEn}
              </h2>
            </div>

            {/* Satirical Fact Body */}
            <div className="flex flex-col gap-4 p-5 sm:p-6">
              <div className="rounded-2xl border border-white/15 bg-slate-800/80 p-4">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
                  {dict.milestoneFactHeading}
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-100">
                  {lang === 'id' ? activeMilestone.factId : activeMilestone.factEn}
                </p>
              </div>

              {/* Phase 1 Finale: Tier 2.5 Preview Banner */}
              {activeMilestone.isPhase1Finale && (
                <div className="rounded-2xl border border-orange-400/45 bg-gradient-to-br from-orange-950/90 to-amber-950/80 p-4">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-orange-200">
                    <Bot className="h-4 w-4 text-orange-300" />
                    <span>{dict.milestoneFinaleBannerTitle}</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-amber-100/90">
                    {dict.milestoneFinaleBannerDesc}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={onDismissMilestone}
                className="flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg transition active:scale-95 hover:from-emerald-300 hover:to-emerald-400"
              >
                {dict.milestoneContinueBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
