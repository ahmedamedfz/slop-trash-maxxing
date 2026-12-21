import {
  Check,
  HardHat,
  Lock,
  ShoppingBag,
  Truck,
  Wrench,
} from 'lucide-react';
import { BAG_DEFS, TOOL_DEFS } from '../sim/config/upgrades';
import type {
  BagId,
  GameState,
  Language,
  SimAction,
  ToolId,
  ToolRackId,
} from '../sim/types';
import { formatRupiah, getTranslations } from '../i18n';
import { UI_THEME } from './theme';

export interface ToolRackPromptProps {
  rackId: ToolRackId | null;
  state: GameState;
  lang: Language;
  selectedIndex: number;
  onSelectIndex: (idx: number) => void;
  onDispatch: (action: SimAction) => void;
}

const RACK_BAGS: readonly BagId[] = [
  'bag_plastic',
  'bag_paper_textile',
  'bag_organic',
  'bag_metal_glass',
  'bag_hazmat',
];

const RACK_TOOLS_MAP: Record<Exclude<ToolRackId, 'rack_bags'>, readonly ToolId[]> = {
  rack_ppe: [
    'rubber_gloves',
    'cutproof_gloves',
    'safety_boots',
    'respirator_mask',
    'hazmat_suit',
    'apd_full',
  ],
  rack_tools: ['sorting_hook', 'hand_magnet'],
  rack_carts: ['handcart', 'cargo_bike', 'motor_cart', 'pickup_truck', 'mini_dump_truck'],
};

interface RackEntry {
  key: string;
  name: string;
  desc: string;
  accentHex: string;
  level: number;
  maxLevel: number;
  statText: string;
  costRp: number | null;
  canAfford: boolean;
  isMaxed: boolean;
  isPhase15Locked: boolean;
  missingPrereqName: string | null;
  action: SimAction | null;
}

function buildRackEntries(
  rackId: ToolRackId,
  state: GameState,
  lang: Language,
): RackEntry[] {
  const dict = getTranslations(lang);

  if (rackId === 'rack_bags') {
    return RACK_BAGS.map((bagId) => {
      const def = BAG_DEFS[bagId];
      const level = state.bags[bagId] ?? 0;
      const maxLevel = def.capacitiesByLevel.length;
      const isPhase15Locked = !def.enabledInPhase1;
      const isMaxed = !isPhase15Locked && level >= maxLevel;
      const nextCost = !isPhase15Locked && !isMaxed ? (def.costsByLevelRp[level] ?? null) : null;
      const currentCap = level > 0 ? (def.capacitiesByLevel[level - 1] ?? 0) : 0;
      const nextCap = !isMaxed ? (def.capacitiesByLevel[level] ?? currentCap) : currentCap;

      let statText: string;
      if (isPhase15Locked) {
        statText = dict.comingSoonPhase15;
      } else if (isMaxed) {
        statText = `${dict.levelShort}${level} · ${currentCap}`;
      } else if (level === 0 && bagId === 'bag_plastic') {
        statText = `${dict.rackBareHandCap} → ${nextCap}`;
      } else {
        statText = `${currentCap} → ${nextCap}`;
      }

      return {
        key: bagId,
        name: lang === 'id' ? def.nameId : def.nameEn,
        desc: lang === 'id' ? def.descId : def.descEn,
        accentHex: def.accentHex,
        level,
        maxLevel,
        statText,
        costRp: nextCost,
        canAfford: nextCost !== null && state.rupiah >= nextCost,
        isMaxed,
        isPhase15Locked,
        missingPrereqName: null,
        action:
          !isPhase15Locked && !isMaxed
            ? { type: 'BUY_BAG_UPGRADE', bagId }
            : null,
      };
    });
  }

  const toolIds = RACK_TOOLS_MAP[rackId];
  return toolIds.map((toolId) => {
    const def = TOOL_DEFS[toolId];
    const level = state.tools[toolId] ?? 0;
    const isMaxed = level >= def.maxLevel;
    const prereqId = def.requiresToolId;
    const prereqMet = !prereqId || (state.tools[prereqId] ?? 0) > 0;
    const prereqDef = prereqId ? TOOL_DEFS[prereqId] : null;
    const missingPrereqName =
      !prereqMet && prereqDef
        ? lang === 'id'
          ? prereqDef.nameId
          : prereqDef.nameEn
        : null;

    const nextCost = !isMaxed ? (def.costsByLevelRp[level] ?? null) : null;
    const statText =
      def.maxLevel > 1
        ? `${dict.levelShort}${level}/${def.maxLevel}`
        : isMaxed
          ? dict.maxed
          : `${dict.tierLabel} ${def.tier}`;

    return {
      key: toolId,
      name: lang === 'id' ? def.nameId : def.nameEn,
      desc: lang === 'id' ? def.descId : def.descEn,
      accentHex: def.tier === 2 ? '#f59e0b' : '#38bdf8',
      level,
      maxLevel: def.maxLevel,
      statText,
      costRp: nextCost,
      canAfford: nextCost !== null && prereqMet && state.rupiah >= nextCost,
      isMaxed,
      isPhase15Locked: false,
      missingPrereqName,
      action: !isMaxed && prereqMet ? { type: 'BUY_TOOL_UPGRADE', toolId } : null,
    };
  });
}

function RackIcon({ rackId }: { rackId: ToolRackId }) {
  switch (rackId) {
    case 'rack_bags':
      return <ShoppingBag className="h-4 w-4 text-sky-300" />;
    case 'rack_ppe':
      return <HardHat className="h-4 w-4 text-emerald-300" />;
    case 'rack_tools':
      return <Wrench className="h-4 w-4 text-amber-300" />;
    case 'rack_carts':
      return <Truck className="h-4 w-4 text-orange-300" />;
  }
}

export function ToolRackPrompt({
  rackId,
  state,
  lang,
  selectedIndex,
  onSelectIndex,
  onDispatch,
}: ToolRackPromptProps) {
  if (!rackId) return null;

  const dict = getTranslations(lang);
  const entries = buildRackEntries(rackId, state, lang);
  if (entries.length === 0) return null;

  const clampedIdx = Math.max(0, Math.min(entries.length - 1, selectedIndex));
  const selectedEntry = entries[clampedIdx]!;

  const stepSelection = (delta: number) => {
    if (entries.length <= 1) return;
    const next = Math.max(0, Math.min(entries.length - 1, clampedIdx + delta));
    if (next !== clampedIdx) {
      onSelectIndex(next);
    }
  };

  return (
    <section
      className={`pointer-events-auto fixed bottom-4 left-1/2 z-30 w-[calc(100%-1rem)] max-w-md -translate-x-1/2 rounded-3xl border border-amber-300/35 p-3 sm:bottom-5 sm:p-3.5 ${UI_THEME.cardSurface}`}
      onWheel={(e) => {
        if (Math.abs(e.deltaY) < 4) return;
        e.stopPropagation();
        stepSelection(e.deltaY > 0 ? 1 : -1);
      }}
    >
      {/* Header */}
      <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10">
            <RackIcon rackId={rackId} />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
              {dict.rackHubBadge}
            </div>
            <h3 className="text-sm font-extrabold leading-tight text-white">
              {dict.rackTitles[rackId]}
            </h3>
          </div>
        </div>
        <span className="hidden text-[10px] font-semibold text-slate-400 sm:inline">
          {dict.rackScrollHint}
        </span>
      </div>

      {/* Equipment List */}
      <div className="flex flex-col gap-1.5">
        {entries.map((entry, idx) => {
          const isSelected = idx === clampedIdx;
          const isUnavailable =
            entry.isPhase15Locked || entry.missingPrereqName !== null || entry.isMaxed;
          const actionLabel = entry.level === 0 ? dict.buy : dict.upgrade;

          return (
            <button
              key={entry.key}
              type="button"
              onClick={() => {
                if (!isSelected) {
                  onSelectIndex(idx);
                  return;
                }
                if (entry.action && entry.canAfford) {
                  onDispatch(entry.action);
                }
              }}
              className={`flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border px-2.5 py-2 text-left transition active:scale-[0.99] ${
                isSelected
                  ? 'border-amber-300/75 bg-slate-900/95 ring-1 ring-amber-300/35'
                  : 'border-white/10 bg-slate-900/55 hover:border-white/25 hover:bg-slate-900/80'
              } ${entry.isPhase15Locked || entry.missingPrereqName ? 'opacity-65' : ''}`}
            >
              {/* Left: Accent dot + Name + Level/Capacity */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/30"
                  style={{ backgroundColor: entry.accentHex }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-extrabold text-white">
                      {entry.name}
                    </span>
                    <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                      {entry.statText}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Status / [F] Buy CTA */}
              <div className="shrink-0">
                {entry.isPhase15Locked ? (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/20 px-2 py-1 text-[10px] font-bold text-indigo-200">
                    <Lock className="h-3 w-3" />
                    {dict.comingSoonPhase15}
                  </span>
                ) : entry.isMaxed ? (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/20 px-2 py-1 text-[10px] font-extrabold text-emerald-300">
                    <Check className="h-3 w-3" />
                    {dict.maxed}
                  </span>
                ) : entry.missingPrereqName ? (
                  <span className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-2 py-1 text-[10px] font-bold text-slate-400">
                    <Lock className="h-3 w-3" />
                    {dict.requiresPrefix} {entry.missingPrereqName}
                  </span>
                ) : isSelected ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-extrabold shadow-sm ${
                      entry.canAfford
                        ? 'bg-gradient-to-b from-emerald-400 to-emerald-500 text-slate-950'
                        : 'border border-white/15 bg-slate-800 text-slate-400'
                    }`}
                  >
                    <kbd
                      className={`${UI_THEME.keycap} ${
                        entry.canAfford ? UI_THEME.keycapInline : UI_THEME.keycapMuted
                      }`}
                    >
                      F
                    </kbd>
                    <span>
                      {actionLabel} ({formatRupiah(entry.costRp ?? 0, lang)})
                    </span>
                  </span>
                ) : (
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      !isUnavailable && entry.canAfford
                        ? UI_THEME.accentSuccess
                        : 'text-slate-400'
                    }`}
                  >
                    {formatRupiah(entry.costRp ?? 0, lang)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected item short description + mobile hint */}
      <div className={`mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] leading-snug ${UI_THEME.textMuted}`}>
        <p className="min-w-0 flex-1">{selectedEntry.desc}</p>
      </div>
    </section>
  );
}
