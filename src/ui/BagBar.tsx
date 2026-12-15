import { Hand, Lock, Package } from 'lucide-react';
import { BAG_DEFS, BAG_IDS } from '../sim/config/upgrades';
import { WASTE_BY_ID } from '../sim/config/wasteCatalog';
import type { BagId, GameState, Language } from '../sim/types';
import { formatGroupShort, formatWeight, getTranslations } from '../i18n';

export interface BagBarProps {
  state: GameState;
  lang: Language;
  bagCapacities: Record<BagId, number>;
  onOpenShop: () => void;
}

interface BagUsage {
  count: number;
  weightKg: number;
}

function computeBagUsage(state: GameState): Record<BagId, BagUsage> {
  const usage: Record<BagId, BagUsage> = {
    bag_organic: { count: 0, weightKg: 0 },
    bag_paper_textile: { count: 0, weightKg: 0 },
    bag_plastic: { count: 0, weightKg: 0 },
    bag_metal_glass: { count: 0, weightKg: 0 },
    bag_hazmat: { count: 0, weightKg: 0 },
  };

  for (const entry of Object.values(state.inventory)) {
    if (entry.count <= 0) continue;
    const def = WASTE_BY_ID[entry.itemId];
    if (!def) continue;
    usage[def.bagId].count += entry.count;
    usage[def.bagId].weightKg += entry.count * def.unitWeightKg;
  }

  return usage;
}

export function BagBar({ state, lang, bagCapacities, onOpenShop }: BagBarProps) {
  const dict = getTranslations(lang);
  const usage = computeBagUsage(state);
  const isBareHands = state.bags.bag_plastic === 0;
  const bareHandsUsed = state.inventory['plastic_pet_clear']?.count ?? 0;

  return (
    <aside
      aria-label="Group Bags"
      className="pointer-events-none fixed bottom-2 left-2 right-2 z-20 flex flex-col items-start gap-1.5 sm:bottom-3 sm:left-3 sm:right-auto"
    >
      {/* Bare-hands starter highlight banner */}
      {isBareHands && (
        <button
          type="button"
          onClick={onOpenShop}
          className="pointer-events-auto flex cursor-pointer items-center gap-2 rounded-xl border border-sky-300/45 bg-slate-900/85 px-3 py-1.5 text-left text-xs text-white shadow-lg backdrop-blur-md transition active:scale-95 hover:border-sky-300/80"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-400/20 text-sky-300">
            <Hand className="h-3.5 w-3.5" />
          </span>
          <div className="leading-tight">
            <div className="font-bold text-sky-200">
              {dict.bareHandsTitle}:{' '}
              <span className="font-mono text-white">{bareHandsUsed}/1 PET</span>
            </div>
            <div className="text-[10px] text-slate-300">{dict.bareHandsHint}</div>
          </div>
        </button>
      )}

      {/* 5 Group Bag Pills */}
      <div className="pointer-events-auto flex w-full gap-1.5 overflow-x-auto pb-0.5 sm:w-auto sm:flex-wrap sm:overflow-visible">
        {BAG_IDS.map((bagId) => {
          const def = BAG_DEFS[bagId];
          const level = state.bags[bagId] ?? 0;
          const isPhase1LockedPreview = !def.enabledInPhase1;
          const isUnlocked = level > 0 && def.enabledInPhase1;
          const used = usage[bagId].count;
          const weightKg = usage[bagId].weightKg;
          const cap = isUnlocked
            ? bagCapacities[bagId] ?? 0
            : bagId === 'bag_plastic' && isBareHands
              ? 1
              : 0;
          const fillPct = cap > 0 ? Math.min(100, (used / cap) * 100) : 0;
          const isFull = cap > 0 && used >= cap;

          const cardClasses = isUnlocked
            ? 'border-white/20 bg-slate-900/80 text-white hover:border-white/35'
            : isPhase1LockedPreview
              ? 'border-indigo-400/25 bg-slate-900/60 text-slate-300/80'
              : 'border-amber-300/30 bg-slate-900/70 text-slate-200 hover:border-amber-300/70';

          return (
            <button
              key={bagId}
              type="button"
              onClick={onOpenShop}
              className={`group flex min-w-[112px] shrink-0 cursor-pointer flex-col gap-1 rounded-2xl border px-2.5 py-2 text-left shadow-md backdrop-blur-md transition active:scale-95 sm:min-w-[126px] ${cardClasses}`}
              title={lang === 'id' ? def.descId : def.descEn}
            >
              {/* Header row */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/25"
                    style={{ backgroundColor: def.accentHex }}
                  />
                  <span className="truncate text-[11px] font-bold tracking-tight">
                    {formatGroupShort(lang, def.group)}
                  </span>
                </div>
                {isUnlocked ? (
                  <span className="font-mono text-[10px] font-semibold text-slate-300">
                    {dict.levelShort}
                    {level}
                  </span>
                ) : (
                  <Lock className="h-3 w-3 shrink-0 text-amber-300/90" />
                )}
              </div>

              {/* Capacity & Progress Bar */}
              {isUnlocked || (bagId === 'bag_plastic' && isBareHands) ? (
                <>
                  <div className="flex items-baseline justify-between gap-1">
                    <span
                      className={`font-mono text-xs font-extrabold tabular-nums ${
                        isFull ? 'text-amber-300' : 'text-white'
                      }`}
                    >
                      {used}/{cap}
                    </span>
                    <span className="font-mono text-[10px] text-slate-300">
                      {weightKg > 0 ? formatWeight(weightKg, lang) : dict.bagEmpty}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{
                        width: `${fillPct}%`,
                        backgroundColor: isFull ? '#f59e0b' : def.accentHex,
                      }}
                    />
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-1 pt-0.5 text-[10px] font-semibold">
                  <Package className="h-3 w-3 shrink-0 opacity-70" />
                  <span className={isPhase1LockedPreview ? 'text-indigo-300' : 'text-amber-300'}>
                    {isPhase1LockedPreview ? dict.comingSoonPhase15 : dict.tapToUnlock}
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
