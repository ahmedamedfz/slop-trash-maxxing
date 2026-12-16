import { Coffee, Cross, HeartPulse, Sparkles } from 'lucide-react';
import type { GameConfig, GameState, HealingItemDef, Language, SimAction } from '../sim/types';
import { formatRupiah, getTranslations } from '../i18n';
import { UI_THEME } from './theme';

export interface WarungP3KPromptProps {
  open: boolean;
  state: GameState;
  config: GameConfig;
  lang: Language;
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
  onDispatch: (action: SimAction) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function HealingItemIcon({ item }: { item: HealingItemDef }) {
  if (item.clearInjury > 0 && item.clearFatigue > 0) {
    return <HeartPulse className="h-4 w-4 text-rose-300" />;
  }
  if (item.clearInjury > 0) {
    return <Cross className="h-4 w-4 text-rose-400" />;
  }
  return <Coffee className="h-4 w-4 text-amber-300" />;
}

export function WarungP3KPrompt({
  open,
  state,
  config,
  lang,
  selectedIndex,
  onSelectIndex,
  onDispatch,
}: WarungP3KPromptProps) {
  if (!open) return null;

  const dict = getTranslations(lang);
  const items = config.healingItems;
  if (items.length === 0) return null;

  const clampedIdx = clamp(selectedIndex, 0, items.length - 1);
  const selectedItem = items[clampedIdx]!;

  const maxStamina = Math.max(1, state.player.maxStamina);
  const fatiguePenalty = clamp(state.player.fatiguePenalty ?? 0, 0, maxStamina);
  const injuryPenalty = clamp(state.player.injuryPenalty ?? 0, 0, maxStamina);
  const minEffective = config.worldTuning.minEffectiveMaxStamina;
  const effectiveMax = Math.max(
    minEffective,
    Math.round(maxStamina - fatiguePenalty - injuryPenalty),
  );

  const fatiguePct = Math.round((fatiguePenalty / maxStamina) * 100);
  const injuryPct = Math.round((injuryPenalty / maxStamina) * 100);
  const effectivePct = clamp(100 - fatiguePct - injuryPct, Math.round((minEffective / maxStamina) * 100), 100);
  const isFullyHealthy = fatiguePct === 0 && injuryPct === 0;

  const stepSelection = (delta: number) => {
    if (items.length <= 1) return;
    const next = clamp(clampedIdx + delta, 0, items.length - 1);
    if (next !== clampedIdx) {
      onSelectIndex(next);
    }
  };

  return (
    <section
      className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-rose-300/35 p-3 sm:bottom-5 sm:p-3.5 ${UI_THEME.cardSurface}`}
      onWheel={(e) => {
        if (Math.abs(e.deltaY) < 4) return;
        e.stopPropagation();
        stepSelection(e.deltaY > 0 ? 1 : -1);
      }}
    >
      {/* Header */}
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-300/35 bg-gradient-to-br from-amber-500/25 to-rose-500/25">
            <Coffee className="h-4 w-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <h3 className={`truncate text-sm font-extrabold leading-tight ${UI_THEME.textPrimary}`}>
              {dict.warungTitle}
            </h3>
            <p className={`truncate text-[11px] ${UI_THEME.textMuted}`}>{dict.warungSubtitle}</p>
          </div>
        </div>
        <span className="hidden shrink-0 text-[10px] font-semibold text-slate-400 sm:inline">
          {dict.warungScrollHint}
        </span>
      </div>

      {/* Effective Max Stamina Breakdown Strip */}
      <div className="mb-2.5 rounded-2xl border border-white/10 bg-slate-900/75 px-2.5 py-2">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
          <span className="font-bold text-slate-200">
            {dict.effectiveMaxLabel}:{' '}
            <span className={`font-mono font-extrabold ${UI_THEME.accentSuccess}`}>
              {effectiveMax}/{Math.round(maxStamina)}
            </span>
          </span>

          {isFullyHealthy ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
              <Sparkles className="h-3 w-3" />
              {dict.warungHealthyBadge}
            </span>
          ) : (
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold">
              <span
                className={`rounded-md px-1.5 py-0.5 ${
                  fatiguePct > 0
                    ? 'bg-slate-600/60 text-slate-200 ring-1 ring-slate-400/40'
                    : 'bg-white/5 text-slate-500'
                }`}
              >
                {dict.fatigueLabel} -{fatiguePct}%
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 ${
                  injuryPct > 0
                    ? 'bg-rose-600/35 text-rose-200 ring-1 ring-rose-400/50'
                    : 'bg-white/5 text-slate-500'
                }`}
              >
                {dict.injuryLabel} -{injuryPct}%
              </span>
            </div>
          )}
        </div>

        {/* 3-Segment Horizontal Preview Bar (Effective Emerald | Striped Red Injury | Grey Fatigue) */}
        <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-800 ring-1 ring-white/10">
          <div
            className="h-full bg-emerald-400 transition-all duration-200"
            style={{ width: `${effectivePct}%` }}
          />
          {injuryPct > 0 && (
            <div
              className="h-full transition-all duration-200"
              style={{
                width: `${injuryPct}%`,
                backgroundImage:
                  'repeating-linear-gradient(135deg, #dc2626 0 4px, #fca5a5 4px 7px)',
              }}
            />
          )}
          {fatiguePct > 0 && (
            <div
              className="h-full bg-slate-400 transition-all duration-200"
              style={{ width: `${fatiguePct}%` }}
            />
          )}
        </div>
      </div>

      {/* Healing Items List */}
      <div className="flex flex-col gap-1.5">
        {items.map((item, idx) => {
          const isSelected = idx === clampedIdx;
          const itemName = lang === 'id' ? item.nameId : item.nameEn;
          const canAfford = state.rupiah >= item.costRp;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (!isSelected) {
                  onSelectIndex(idx);
                  return;
                }
                if (canAfford) {
                  onDispatch({ type: 'BUY_HEALING', healingId: item.id });
                }
              }}
              className={`flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border px-2.5 py-2 text-left transition active:scale-[0.99] ${
                isSelected
                  ? 'border-amber-300/75 bg-slate-900/95 ring-1 ring-amber-300/35'
                  : 'border-white/10 bg-slate-900/55 hover:border-white/25 hover:bg-slate-900/80'
              }`}
            >
              {/* Left: Icon + Name + Effect Chips */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/10"
                  style={{ backgroundColor: `${item.accentHex}28` }}
                >
                  <HealingItemIcon item={item} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-xs font-extrabold ${UI_THEME.textPrimary}`}>
                    {itemName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[9px] font-bold">
                    {item.clearFatigue > 0 && (
                      <span className="rounded bg-slate-600/55 px-1.5 py-0.2 text-slate-200">
                        -{item.clearFatigue >= 100 ? 'ALL' : item.clearFatigue} {dict.fatigueLabel}
                      </span>
                    )}
                    {item.clearInjury > 0 && (
                      <span className="rounded bg-rose-500/30 px-1.5 py-0.2 text-rose-200">
                        -{item.clearInjury >= 100 ? 'ALL' : item.clearInjury} {dict.injuryLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: [F] Buy CTA or Price */}
              <div className="shrink-0">
                {isSelected ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-extrabold shadow-sm ${
                      canAfford
                        ? 'bg-gradient-to-b from-emerald-400 to-emerald-500 text-slate-950'
                        : 'border border-white/15 bg-slate-800 text-slate-400'
                    }`}
                  >
                    <kbd
                      className={`${UI_THEME.keycap} ${
                        canAfford ? UI_THEME.keycapInline : UI_THEME.keycapMuted
                      }`}
                    >
                      F
                    </kbd>
                    <span>
                      {dict.buy} ({formatRupiah(item.costRp, lang)})
                    </span>
                  </span>
                ) : (
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      canAfford ? UI_THEME.accentSuccess : 'text-slate-400'
                    }`}
                  >
                    {formatRupiah(item.costRp, lang)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected item short description */}
      <div className={`mt-2 border-t border-white/10 pt-2 text-[11px] leading-snug ${UI_THEME.textMuted}`}>
        <p>{lang === 'id' ? selectedItem.descId : selectedItem.descEn}</p>
      </div>
    </section>
  );
}
