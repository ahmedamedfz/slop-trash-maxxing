import { useEffect, useState } from 'react';
import {
  Backpack,
  CheckCircle2,
  Cog,
  Coins,
  Link2,
  Lock,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  MACHINE_DEFS,
  MACHINE_IDS,
  getMachineHopperCapacity,
  getMachineSpeedMultiplier,
  getMachineValueMultiplier,
} from '../sim/config/machines';
import { BAG_DEFS, BAG_IDS, TOOL_DEFS, TOOL_IDS } from '../sim/config/upgrades';
import type { GameState, Language, SimAction, ToolId, WasteTag } from '../sim/types';
import { formatRupiah, formatTag, getTranslations } from '../i18n';

export interface UpgradeShopModalProps {
  open: boolean;
  state: GameState;
  lang: Language;
  onClose: () => void;
  onDispatch: (action: SimAction) => void;
}

type ShopTab = 'tier1' | 'tier2';

const TOOL_BENEFIT_PILLS: Record<
  ToolId,
  { tags?: readonly WasteTag[]; badgesId?: readonly string[]; badgesEn?: readonly string[] }
> = {
  rubber_gloves: { tags: ['Dirty', 'Organic'] },
  cutproof_gloves: { tags: ['Sharp'] },
  safety_boots: { badgesId: ['+25% Jalan'], badgesEn: ['+25% Speed'] },
  sorting_hook: { badgesId: ['Jangkauan +', 'Pungut Cepat'], badgesEn: ['+Reach', 'Fast Pick'] },
  hand_magnet: { tags: ['Metallic'], badgesId: ['Auto-Tarik'], badgesEn: ['Auto-Pull'] },
  handcart: { badgesId: ['Tas ×2.5'], badgesEn: ['Bags ×2.5'] },
  motor_cart: { badgesId: ['Tas ×5', '+50% Jalan'], badgesEn: ['Bags ×5', '+50% Speed'] },
  apd_full: { badgesId: ['Anti-Lelah', 'Regen ×2'], badgesEn: ['No Tag Drain', '2× Regen'] },
};

export function UpgradeShopModal({
  open,
  state,
  lang,
  onClose,
  onDispatch,
}: UpgradeShopModalProps) {
  const [activeTab, setActiveTab] = useState<ShopTab>('tier1');
  const dict = getTranslations(lang);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={dict.shopTitle}
    >
      <div
        className="flex h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-white/20 bg-slate-900 text-white shadow-2xl sm:h-auto sm:max-h-[86vh] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950/60 px-4 py-3.5 sm:px-6">
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
              {dict.shopTitle}
            </h2>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-bold text-amber-300">
              <Coins className="h-3.5 w-3.5" />
              <span>{formatRupiah(state.rupiah, lang)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-slate-200 transition active:scale-95 hover:bg-white/20"
            aria-label={dict.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-2 border-b border-white/10 bg-slate-950/40 p-3 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('tier1')}
            className={`flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-2xl px-3 py-2 text-xs font-extrabold transition sm:text-sm ${
              activeTab === 'tier1'
                ? 'bg-emerald-500 text-slate-950 shadow-lg'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Backpack className="h-4 w-4 shrink-0" />
            <span className="truncate">{dict.shopTabTier1}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tier2')}
            className={`flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-2xl px-3 py-2 text-xs font-extrabold transition sm:text-sm ${
              activeTab === 'tier2'
                ? 'bg-sky-400 text-slate-950 shadow-lg'
                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Cog className="h-4 w-4 shrink-0" />
            <span className="truncate">{dict.shopTabTier2}</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {activeTab === 'tier1' ? (
            <div className="flex flex-col gap-6">
              {/* Section 1: 5 Group Bags */}
              <div>
                <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                  <Backpack className="h-4 w-4" />
                  <span>{dict.shopSectionBags}</span>
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {BAG_IDS.map((bagId) => {
                    const def = BAG_DEFS[bagId];
                    const level = state.bags[bagId] ?? 0;
                    const maxLevel = def.capacitiesByLevel.length;
                    const isMaxed = level >= maxLevel;
                    const isDisabledPhase = !def.enabledInPhase1;
                    const nextCost = !isMaxed ? def.costsByLevelRp[level] ?? 0 : 0;
                    const canAfford = state.rupiah >= nextCost;
                    const currentCap =
                      level > 0
                        ? def.capacitiesByLevel[level - 1]
                        : bagId === 'bag_plastic'
                          ? 1
                          : 0;
                    const nextCap = !isMaxed ? def.capacitiesByLevel[level] : currentCap;

                    return (
                      <div
                        key={bagId}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 ${
                          isDisabledPhase
                            ? 'border-indigo-400/25 bg-slate-800/40 opacity-80'
                            : 'border-white/15 bg-slate-800/75'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/25"
                                style={{ backgroundColor: def.accentHex }}
                              />
                              <h4 className="text-sm font-extrabold text-white">
                                {lang === 'id' ? def.nameId : def.nameEn}
                              </h4>
                            </div>
                            <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                              {dict.levelShort}
                              {level}/{maxLevel}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                            {lang === 'id' ? def.descId : def.descEn}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-lg bg-slate-900/80 px-2 py-0.5 font-mono font-semibold text-sky-200">
                              {dict.shopCapacityLabel}: {currentCap}
                              {!isMaxed && !isDisabledPhase ? ` → ${nextCap}` : ''}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              (2→4→6→8→10→25)
                            </span>
                          </div>
                        </div>

                        {isDisabledPhase ? (
                          <div className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-950/50 text-xs font-bold text-indigo-200">
                            <Lock className="h-3.5 w-3.5" />
                            <span>{dict.comingSoonPhase15}</span>
                          </div>
                        ) : isMaxed ? (
                          <div className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 text-xs font-extrabold text-emerald-300">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>{dict.maxed}</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => onDispatch({ type: 'BUY_BAG_UPGRADE', bagId })}
                            className="flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-extrabold text-emerald-950 transition active:scale-95 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-white/45"
                          >
                            <span>
                              {level === 0 ? dict.buy : dict.upgrade} ·{' '}
                              {formatRupiah(nextCost, lang)}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 2: Tools, PPE & Vehicles */}
              <div>
                <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  <ShieldCheck className="h-4 w-4" />
                  <span>{dict.shopSectionTools}</span>
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {TOOL_IDS.map((toolId) => {
                    const def = TOOL_DEFS[toolId];
                    const level = state.tools[toolId] ?? 0;
                    const isMaxed = level >= def.maxLevel;
                    const reqId = def.requiresToolId;
                    const reqMet = !reqId || (state.tools[reqId] ?? 0) > 0;
                    const reqName = reqId
                      ? lang === 'id'
                        ? TOOL_DEFS[reqId].nameId
                        : TOOL_DEFS[reqId].nameEn
                      : '';
                    const nextCost = !isMaxed ? def.costsByLevelRp[level] ?? 0 : 0;
                    const canAfford = state.rupiah >= nextCost;
                    const benefits = TOOL_BENEFIT_PILLS[toolId];
                    const extraBadges = lang === 'id' ? benefits.badgesId : benefits.badgesEn;

                    return (
                      <div
                        key={toolId}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 ${
                          reqMet
                            ? 'border-white/15 bg-slate-800/75'
                            : 'border-white/10 bg-slate-800/45 opacity-80'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  def.tier === 2
                                    ? 'bg-purple-500/30 text-purple-200'
                                    : 'bg-sky-500/25 text-sky-200'
                                }`}
                              >
                                {dict.tierLabel} {def.tier}
                              </span>
                              <h4 className="text-sm font-extrabold text-white">
                                {lang === 'id' ? def.nameId : def.nameEn}
                              </h4>
                            </div>
                            <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                              {dict.levelShort}
                              {level}/{def.maxLevel}
                            </span>
                          </div>

                          <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                            {lang === 'id' ? def.descId : def.descEn}
                          </p>

                          {/* Tag & Benefit Pills */}
                          <div className="mt-2 flex flex-wrap gap-1">
                            {benefits.tags?.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-200"
                              >
                                {formatTag(lang, tag)}
                              </span>
                            ))}
                            {extraBadges?.map((badge) => (
                              <span
                                key={badge}
                                className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200"
                              >
                                {badge}
                              </span>
                            ))}
                          </div>
                        </div>

                        {!reqMet ? (
                          <div className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-950/40 px-2 text-center text-[11px] font-bold text-amber-200">
                            <Lock className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {dict.requiresPrefix} {reqName}
                            </span>
                          </div>
                        ) : isMaxed ? (
                          <div className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 text-xs font-extrabold text-emerald-300">
                            <CheckCircle2 className="h-4 w-4" />
                            <span>{dict.maxed}</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canAfford}
                            onClick={() => onDispatch({ type: 'BUY_TOOL_UPGRADE', toolId })}
                            className="flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-2 text-xs font-extrabold text-amber-950 transition active:scale-95 hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-white/45"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            <span>
                              {level === 0 ? dict.buy : dict.upgrade} ·{' '}
                              {formatRupiah(nextCost, lang)}
                            </span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            /* Tab 2: Tier 2 Processing Machines */
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-2.5 rounded-2xl border border-sky-400/30 bg-sky-950/40 p-3 text-xs text-sky-100">
                <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                <div>
                  <span className="font-extrabold text-sky-300">{dict.shopWasherChainBadge}: </span>
                  <span>{dict.shopAutoChainExplainer}</span>
                </div>
              </div>

              <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-sky-300">
                <Cog className="h-4 w-4" />
                <span>{dict.shopSectionMachines}</span>
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {MACHINE_IDS.map((machineId) => {
                  const def = MACHINE_DEFS[machineId];
                  const machine = state.machines[machineId];
                  const level = machine.level;
                  const isMaxed = level >= def.maxLevel;
                  const nextCost = !isMaxed ? def.upgradeCostsRp[level] ?? 0 : 0;
                  const canAfford = state.rupiah >= nextCost;

                  const curSpeed = getMachineSpeedMultiplier(Math.max(1, level));
                  const nextSpeed = getMachineSpeedMultiplier(Math.min(def.maxLevel, level + 1));
                  const curVal = getMachineValueMultiplier(Math.max(1, level));
                  const nextVal = getMachineValueMultiplier(Math.min(def.maxLevel, level + 1));
                  const curHopper =
                    level > 0 ? getMachineHopperCapacity(machineId, level) : def.baseHopperCapacity;
                  const nextHopper = getMachineHopperCapacity(
                    machineId,
                    Math.min(def.maxLevel, level + 1),
                  );

                  return (
                    <div
                      key={machineId}
                      className="flex flex-col justify-between gap-3 rounded-2xl border border-white/15 bg-slate-800/75 p-3.5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white/25"
                              style={{ backgroundColor: def.accentHex }}
                            />
                            <h4 className="text-sm font-extrabold text-white">
                              {lang === 'id' ? def.nameId : def.nameEn}
                            </h4>
                          </div>
                          <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                            {dict.levelShort}
                            {level}/{def.maxLevel}
                          </span>
                        </div>

                        <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                          {lang === 'id' ? def.descId : def.descEn}
                        </p>

                        {/* Accepted Tags */}
                        <div className="mt-2 flex flex-wrap gap-1">
                          {def.requireAnyTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-200"
                            >
                              {formatTag(lang, tag)}
                            </span>
                          ))}
                          {machineId === 'washer' && (
                            <span className="rounded-full bg-sky-400/25 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                              Auto-Chain
                            </span>
                          )}
                        </div>

                        {/* Multiplier previews */}
                        <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl bg-slate-900/75 p-2 text-center font-mono text-[10px]">
                          <div>
                            <div className="text-slate-400">{dict.shopSpeedLabel}</div>
                            <div className="font-bold text-sky-300">
                              {curSpeed.toFixed(2)}×
                              {level > 0 && !isMaxed ? `→${nextSpeed.toFixed(2)}×` : ''}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">{dict.shopValueLabel}</div>
                            <div className="font-bold text-emerald-300">
                              {curVal.toFixed(2)}×
                              {level > 0 && !isMaxed ? `→${nextVal.toFixed(2)}×` : ''}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-400">{dict.shopHopperLabel}</div>
                            <div className="font-bold text-amber-300">
                              {curHopper}
                              {level > 0 && !isMaxed ? `→${nextHopper}` : ''}
                            </div>
                          </div>
                        </div>
                      </div>

                      {isMaxed ? (
                        <div className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 text-xs font-extrabold text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" />
                          <span>{dict.maxed}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => onDispatch({ type: 'BUY_MACHINE_UPGRADE', machineId })}
                          className="flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold text-slate-950 transition active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                          style={{
                            backgroundColor: canAfford ? def.accentHex : undefined,
                          }}
                        >
                          <span>
                            {level === 0 ? dict.build : dict.upgrade} ·{' '}
                            {formatRupiah(nextCost, lang)}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
