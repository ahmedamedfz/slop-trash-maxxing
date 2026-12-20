import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Droplets,
  Footprints,
  Lock,
  ShoppingBag,
  Skull,
  Sparkles,
} from 'lucide-react';
import type { GameState, Language, NearbyTrashCandidate } from '../sim/types';
import { getTranslations } from '../i18n';
import { UI_THEME } from './theme';

export interface SpatialHudProps {
  anchor: { x: number; y: number; visible: boolean };
  state: GameState;
  lang: Language;
  candidates: NearbyTrashCandidate[];
  selectedIndex: number;
  nearFullBagLabel: string | null;
  onSelectIndex: (idx: number) => void;
  onPick: (uid: string) => void;
  onStruggleSinkTrap: () => void;
}

const WINDOW_SIZE = 5;
const LIST_WIDTH = 228;
const LIST_ESTIMATED_HEIGHT = 232;
const SINK_CARD_WIDTH = 236;
const SINK_CARD_ESTIMATED_HEIGHT = 172;

// Arc geometry: left-curving Genshin-style arc beside character
const ARC_TOP_TO_BOTTOM = 'M 34 8 A 32 32 0 0 0 34 66';
const ARC_BOTTOM_TO_TOP = 'M 34 66 A 32 32 0 0 1 34 8';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function SpatialHud({
  anchor,
  state,
  lang,
  candidates,
  selectedIndex,
  nearFullBagLabel,
  onSelectIndex,
  onPick,
  onStruggleSinkTrap,
}: SpatialHudProps) {
  const dict = getTranslations(lang);
  const touchStartYRef = useRef<number | null>(null);
  const svgUid = useId().replace(/:/g, '');
  const injuryMaskId = `stamina-injury-mask-${svgUid}`;

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!anchor.visible) return null;

  // 1. Two-Layer Genshin-Style Curved Stamina Arc (upper-left of character)
  const maxStamina = Math.max(1, state.player.maxStamina);
  const fatiguePenalty = clamp(state.player.fatiguePenalty ?? 0, 0, maxStamina);
  const injuryPenalty = clamp(state.player.injuryPenalty ?? 0, 0, maxStamina);
  const isExhausted = state.player.exhaustedTimerSec > 0;

  const isStaminaVisible =
    state.player.stamina < maxStamina - 0.5 ||
    fatiguePenalty > 1 ||
    injuryPenalty > 1 ||
    isExhausted;
  const isStaminaHidden = !isStaminaVisible;

  const staminaPct = clamp((state.player.stamina / maxStamina) * 100, 0, 100);
  const fatiguePct = clamp((fatiguePenalty / maxStamina) * 100, 0, 100);
  const injuryPct = clamp((injuryPenalty / maxStamina) * 100, 0, Math.max(0, 100 - fatiguePct));

  const effectiveMaxPct = Math.max(1, 100 - fatiguePct - injuryPct);
  const relativeStaminaRatio = staminaPct / effectiveMaxPct;

  const arcColor = isExhausted
    ? '#f43f5e'
    : relativeStaminaRatio < 0.4
      ? '#fbbf24'
      : '#34d399';

  const arcLeft = clamp(anchor.x - 86, 8, viewport.w - 56);
  const arcTop = clamp(anchor.y - 64, 52, viewport.h - 84);

  // 2. Diegetic Near-Full Floating Pill (above character head, strictly above [F] list)
  const badgeLeft = clamp(anchor.x, 84, viewport.w - 84);
  const badgeTop = clamp(anchor.y - 108, 54, viewport.h - 48);

  // 3. Terjeblos Struggle QTE Spatial Prompt (right beside character)
  const sinkTrap = state.player.sinkTrap?.active ? state.player.sinkTrap : null;
  const sinkLeft = clamp(anchor.x + 48, 10, Math.max(10, viewport.w - SINK_CARD_WIDTH - 10));
  const sinkTop = clamp(
    anchor.y - 72,
    56,
    Math.max(56, viewport.h - SINK_CARD_ESTIMATED_HEIGHT - 16),
  );

  // 4. Genshin-Style Vertical [F] Scrollable Proximity Pickup List (right of character)
  const totalCandidates = candidates.length;
  const clampedSelected =
    totalCandidates > 0 ? clamp(selectedIndex, 0, totalCandidates - 1) : 0;

  const halfWindow = Math.floor(WINDOW_SIZE / 2);
  const maxWindowStart = Math.max(0, totalCandidates - WINDOW_SIZE);
  const windowStart = clamp(clampedSelected - halfWindow, 0, maxWindowStart);
  const visibleSlice = candidates.slice(windowStart, windowStart + WINDOW_SIZE);
  const aboveCount = windowStart;
  const belowCount = Math.max(0, totalCandidates - (windowStart + visibleSlice.length));

  const listLeft = clamp(anchor.x + 56, 8, Math.max(8, viewport.w - LIST_WIDTH - 8));
  const listTop = clamp(
    anchor.y - 76,
    54,
    Math.max(54, viewport.h - LIST_ESTIMATED_HEIGHT - 16),
  );

  const stepSelection = (delta: number) => {
    if (totalCandidates <= 1) return;
    const next = clamp(clampedSelected + delta, 0, totalCandidates - 1);
    if (next !== clampedSelected) {
      onSelectIndex(next);
    }
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* Curved Genshin-Style Two-Layer Stamina Arc */}
      <div
        className={`pointer-events-none absolute transition-opacity duration-300 ${
          isStaminaHidden ? 'opacity-0' : 'opacity-100'
        } ${isExhausted ? 'animate-pulse' : ''}`}
        style={{ left: arcLeft, top: arcTop }}
        aria-hidden={isStaminaHidden}
      >
        <svg
          width="46"
          height="74"
          viewBox="0 0 46 74"
          fill="none"
          className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.68)]"
        >
          <defs>
            {/* Mask restricting the striped red injury hatch strictly to the injury segment */}
            <mask id={injuryMaskId}>
              <rect x="0" y="0" width="46" height="74" fill="black" />
              {injuryPct > 0.5 && (
                <path
                  d={ARC_TOP_TO_BOTTOM}
                  stroke="white"
                  strokeWidth="7"
                  strokeLinecap="butt"
                  pathLength={100}
                  strokeDasharray={`${injuryPct} 100`}
                  strokeDashoffset={-fatiguePct}
                />
              )}
            </mask>
          </defs>

          {/* Outer dark backing arc */}
          <path
            d={ARC_TOP_TO_BOTTOM}
            stroke="rgba(15, 23, 42, 0.86)"
            strokeWidth="10"
            strokeLinecap="round"
          />

          {/* Subtle inner rail */}
          <path
            d={ARC_TOP_TO_BOTTOM}
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />

          {/* Segment 1: Live stamina (bottom -> top) */}
          {staminaPct > 0.2 && (
            <path
              d={ARC_BOTTOM_TO_TOP}
              stroke={arcColor}
              strokeWidth="5.5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${staminaPct} 100`}
              strokeDashoffset={0}
              style={{ transition: 'stroke-dasharray 100ms linear, stroke 180ms ease' }}
            />
          )}

          {/* Segment 2: Grey Fatigue Cut (top -> downward) */}
          {fatiguePct > 0.5 && (
            <path
              d={ARC_TOP_TO_BOTTOM}
              stroke="#94a3b8"
              strokeWidth="5.5"
              strokeLinecap="butt"
              pathLength={100}
              strokeDasharray={`${fatiguePct} 100`}
              strokeDashoffset={0}
              style={{ transition: 'stroke-dasharray 180ms ease' }}
            />
          )}

          {/* Segment 3: Striped / Hatched Red Injury Cut (below Fatigue, clearly distinct) */}
          {injuryPct > 0.5 && (
            <g mask={`url(#${injuryMaskId})`}>
              {/* Solid crimson base */}
              <path
                d={ARC_TOP_TO_BOTTOM}
                stroke="#dc2626"
                strokeWidth="6"
                strokeLinecap="butt"
              />
              {/* Crisp high-contrast stripe hatch along the injury segment */}
              <path
                d={ARC_TOP_TO_BOTTOM}
                stroke="#fecaca"
                strokeWidth="5.5"
                strokeLinecap="butt"
                pathLength={100}
                strokeDasharray="2.4 2.6"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Diegetic Near-Full Floating Pill above character head */}
      {nearFullBagLabel && !sinkTrap && (
        <div
          className="pointer-events-none absolute z-40 -translate-x-1/2"
          style={{ left: badgeLeft, top: badgeTop }}
        >
          <div className="flex animate-pulse items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/60 bg-slate-950/85 px-2.5 py-1 text-[11px] font-extrabold text-amber-200 shadow-lg backdrop-blur-md">
            <ShoppingBag className="h-3 w-3 shrink-0 text-amber-400" />
            <span>{nearFullBagLabel || dict.nearFullBagBadge}</span>
          </div>
        </div>
      )}

      {/* Terjeblos Struggle QTE Spatial Prompt */}
      {sinkTrap && (
        <div
          className={`pointer-events-auto absolute rounded-2xl border-2 p-2.5 ${UI_THEME.cardSurface} ${
            sinkTrap.hasSharpInCell
              ? 'border-rose-500/90 shadow-rose-950/70 ring-2 ring-rose-500/35'
              : 'border-amber-400/85 shadow-amber-950/60 ring-2 ring-amber-400/30'
          }`}
          style={{ left: sinkLeft, top: sinkTop, width: SINK_CARD_WIDTH }}
          role="alert"
          aria-live="assertive"
        >
          {/* Urgent Header */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <Footprints
                className={`h-4 w-4 shrink-0 animate-bounce ${
                  sinkTrap.hasSharpInCell ? 'text-rose-400' : 'text-amber-300'
                }`}
              />
              <span
                className={`animate-pulse text-sm font-black uppercase tracking-wider ${
                  sinkTrap.hasSharpInCell ? 'text-rose-300' : 'text-amber-200'
                }`}
              >
                {dict.sinkTrapTitle}
              </span>
            </div>

            {sinkTrap.hasSharpInCell && (
              <span className="inline-flex animate-pulse items-center gap-1 rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white shadow">
                <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                {dict.sinkTrapSharpWarn}
              </span>
            )}
          </div>

          {/* Escape Progress Bar */}
          <div className="mt-2">
            <div className="mb-1 flex items-center justify-between font-mono text-[10px] font-bold">
              <span className={UI_THEME.textMuted}>{dict.sinkTrapHint}</span>
              <span className={UI_THEME.accentMoney}>
                {sinkTrap.pressesDone}/{sinkTrap.pressesNeeded}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 ring-1 ring-white/10">
              <div
                className={`h-full rounded-full transition-all duration-100 ${
                  sinkTrap.hasSharpInCell
                    ? 'bg-gradient-to-r from-rose-500 to-amber-400'
                    : 'bg-gradient-to-r from-amber-400 to-emerald-400'
                }`}
                style={{
                  width: `${clamp(
                    (sinkTrap.pressesDone / Math.max(1, sinkTrap.pressesNeeded)) * 100,
                    0,
                    100,
                  )}%`,
                }}
              />
            </div>
          </div>

          {/* Big Touchable Rapid-Tap Button + [F] / [SPACE] Keycaps */}
          <button
            type="button"
            onClick={onStruggleSinkTrap}
            className={`mt-2.5 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-black uppercase tracking-wide shadow-lg transition active:scale-95 ${
              sinkTrap.hasSharpInCell
                ? 'border-rose-300/80 bg-gradient-to-b from-rose-500 to-rose-600 text-white hover:from-rose-400 hover:to-rose-500'
                : 'border-amber-200/80 bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 hover:from-amber-300 hover:to-orange-400'
            }`}
          >
            <kbd className={`${UI_THEME.keycap} ${UI_THEME.keycapInline}`}>F</kbd>
            <span className="text-[10px] opacity-75">/</span>
            <kbd className={`${UI_THEME.keycap} ${UI_THEME.keycapInline} px-1.5`}>SPACE</kbd>
            <span className="ml-0.5">{dict.sinkTrapTapBtn}</span>
          </button>
        </div>
      )}

      {/* Genshin-Style Vertical [F] Scrollable Proximity Pickup List */}
      {totalCandidates > 0 && !sinkTrap && (
        <div
          className="pointer-events-auto absolute flex flex-col gap-1"
          style={{ left: listLeft, top: listTop, width: LIST_WIDTH }}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) < 4) return;
            e.stopPropagation();
            stepSelection(e.deltaY > 0 ? 1 : -1);
          }}
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) touchStartYRef.current = touch.clientY;
          }}
          onTouchEnd={(e) => {
            const startY = touchStartYRef.current;
            touchStartYRef.current = null;
            const touch = e.changedTouches[0];
            if (startY === null || !touch) return;
            const dy = touch.clientY - startY;
            if (Math.abs(dy) >= 24) {
              stepSelection(dy < 0 ? 1 : -1);
            }
          }}
        >
          {/* Above overflow indicator */}
          {aboveCount > 0 && (
            <button
              type="button"
              onClick={() => stepSelection(-1)}
              className={`mx-auto flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${UI_THEME.pillSurface} ${UI_THEME.textMuted} transition hover:bg-slate-900`}
            >
              <ChevronUp className="h-3 w-3" />
              <span>{aboveCount}</span>
            </button>
          )}

          {/* Sliding 5-row window */}
          <div className="flex flex-col gap-1">
            {visibleSlice.map((candidate, sliceIdx) => {
              const actualIdx = windowStart + sliceIdx;
              const isSelected = actualIdx === clampedSelected;
              const itemName = lang === 'id' ? candidate.item.nameId : candidate.item.nameEn;
              const isLocked = !candidate.canPick;

              return (
                <button
                  key={candidate.node.uid}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      onPick(candidate.node.uid);
                    } else {
                      onSelectIndex(actualIdx);
                    }
                  }}
                  className={`flex min-h-[34px] w-full cursor-pointer items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition active:scale-[0.98] ${
                    isSelected
                      ? isLocked
                        ? `border-rose-400/60 ${UI_THEME.cardSurface} text-slate-200 ring-1 ring-rose-400/30`
                        : `border-amber-300/80 ${UI_THEME.cardSurface} shadow-amber-950/40 ring-1 ring-amber-300/35`
                      : `border-white/10 ${UI_THEME.cardSubtleSurface} hover:border-white/25 hover:bg-slate-900/80`
                  } ${isLocked ? 'opacity-65' : ''}`}
                >
                  {/* [F] Keycap on selected row, small dot spacer otherwise */}
                  {isSelected ? (
                    <span
                      className={`${UI_THEME.keycap} min-w-[22px] ${
                        isLocked
                          ? 'border border-rose-300/50 bg-rose-500/25 text-rose-200'
                          : UI_THEME.keycapActive
                      }`}
                    >
                      F
                    </span>
                  ) : (
                    <span className="w-1 shrink-0" aria-hidden="true" />
                  )}

                  {/* Item color swatch */}
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/40"
                    style={{ backgroundColor: candidate.item.colorHex }}
                  />

                  {/* Item name */}
                  <span className="min-w-0 flex-1 truncate text-xs font-bold leading-tight">
                    {itemName}
                  </span>

                  {/* Status / Hazard / Priority Icons */}
                  <span className="flex shrink-0 items-center gap-1">
                    {candidate.prioritized && candidate.canPick && (
                      <Sparkles
                        className={`h-3.5 w-3.5 ${UI_THEME.accentMoney}`}
                        aria-label="Prioritized"
                      />
                    )}
                    {candidate.hazardWarning === 'sharp' && (
                      <AlertTriangle
                        className={`h-3.5 w-3.5 ${UI_THEME.accentDanger}`}
                        aria-label={dict.tags.Sharp}
                      />
                    )}
                    {candidate.hazardWarning === 'dirty' && (
                      <Droplets
                        className="h-3.5 w-3.5 text-amber-400"
                        aria-label={dict.tags.Dirty}
                      />
                    )}
                    {candidate.hazardWarning === 'toxic' && (
                      <Skull
                        className="h-3.5 w-3.5 text-purple-400"
                        aria-label={dict.tags.Toxic}
                      />
                    )}
                    {isLocked && (
                      <Lock
                        className="h-3 w-3 text-slate-400"
                        aria-label={dict.locked}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Below overflow indicator */}
          {belowCount > 0 && (
            <button
              type="button"
              onClick={() => stepSelection(1)}
              className={`mx-auto flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${UI_THEME.pillSurface} ${UI_THEME.textMuted} transition hover:bg-slate-900`}
            >
              <ChevronDown className="h-3 w-3" />
              <span>{belowCount}</span>
            </button>
          )}

          {/* Subtle tiny footer hint */}
          <div className="px-1 text-center text-[10px] font-semibold text-slate-200/80 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
            {dict.pickupScrollHint}
          </div>
        </div>
      )}
    </div>
  );
}
