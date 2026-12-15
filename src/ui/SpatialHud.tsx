import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Droplets,
  Lock,
  ShoppingBag,
  Skull,
  Sparkles,
} from 'lucide-react';
import type { GameState, Language, NearbyTrashCandidate } from '../sim/types';
import { getTranslations } from '../i18n';

export interface SpatialHudProps {
  anchor: { x: number; y: number; visible: boolean };
  state: GameState;
  lang: Language;
  candidates: NearbyTrashCandidate[];
  selectedIndex: number;
  nearFullBagLabel: string | null;
  onSelectIndex: (idx: number) => void;
  onPick: (uid: string) => void;
}

const WINDOW_SIZE = 5;
const LIST_WIDTH = 228;
const LIST_ESTIMATED_HEIGHT = 232;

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
}: SpatialHudProps) {
  const dict = getTranslations(lang);
  const touchStartYRef = useRef<number | null>(null);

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

  // 1. Genshin-Style Curved Stamina Arc (upper-left of character)
  const maxStamina = Math.max(1, state.player.maxStamina);
  const staminaPct = clamp((state.player.stamina / maxStamina) * 100, 0, 100);
  const isExhausted = state.player.exhaustedTimerSec > 0;
  const isStaminaHidden = state.player.stamina >= maxStamina - 0.5 && !isExhausted;

  const arcColor = isExhausted
    ? '#f43f5e'
    : staminaPct < 45
      ? '#fbbf24'
      : '#34d399';

  const arcLeft = clamp(anchor.x - 86, 8, viewport.w - 56);
  const arcTop = clamp(anchor.y - 64, 52, viewport.h - 84);

  // 2. Diegetic Near-Full Floating Pill (above character head)
  const badgeLeft = clamp(anchor.x, 84, viewport.w - 84);
  const badgeTop = clamp(anchor.y - 84, 54, viewport.h - 48);

  // 3. Genshin-Style Vertical [F] Scrollable Proximity Pickup List (right of character)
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
      {/* Curved Genshin-Style Stamina Arc */}
      <div
        className={`pointer-events-none absolute transition-opacity duration-300 ${
          isStaminaHidden ? 'opacity-0' : 'opacity-100'
        } ${isExhausted ? 'animate-pulse' : ''}`}
        style={{ left: arcLeft, top: arcTop }}
        aria-hidden={isStaminaHidden}
      >
        <svg
          width="44"
          height="74"
          viewBox="0 0 44 74"
          fill="none"
          className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
        >
          {/* Outer dark backing arc */}
          <path
            d="M 34 8 A 32 32 0 0 0 34 66"
            stroke="rgba(15, 23, 42, 0.8)"
            strokeWidth="9"
            strokeLinecap="round"
          />
          {/* Subtle inner rail */}
          <path
            d="M 34 8 A 32 32 0 0 0 34 66"
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {/* Live stamina arc */}
          <path
            d="M 34 8 A 32 32 0 0 0 34 66"
            stroke={arcColor}
            strokeWidth="5"
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray="100"
            strokeDashoffset={100 - staminaPct}
            style={{ transition: 'stroke-dashoffset 100ms linear, stroke 180ms ease' }}
          />
        </svg>
      </div>

      {/* Diegetic Near-Full Floating Pill above character head */}
      {nearFullBagLabel && (
        <div
          className="pointer-events-none absolute -translate-x-1/2"
          style={{ left: badgeLeft, top: badgeTop }}
        >
          <div className="flex animate-pulse items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-300/60 bg-slate-950/85 px-2.5 py-1 text-[11px] font-extrabold text-amber-200 shadow-lg backdrop-blur-md">
            <ShoppingBag className="h-3 w-3 shrink-0 text-amber-400" />
            <span>{nearFullBagLabel || dict.nearFullBagBadge}</span>
          </div>
        </div>
      )}

      {/* Genshin-Style Vertical [F] Scrollable Proximity Pickup List */}
      {totalCandidates > 0 && (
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
              className="mx-auto flex cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-300 backdrop-blur-sm transition hover:bg-slate-900"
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
                        ? 'border-rose-400/60 bg-slate-950/90 text-slate-200 shadow-lg ring-1 ring-rose-400/30 backdrop-blur-md'
                        : 'border-amber-300/80 bg-slate-950/92 text-white shadow-lg shadow-amber-950/40 ring-1 ring-amber-300/35 backdrop-blur-md'
                      : 'border-white/10 bg-slate-950/65 text-slate-200 backdrop-blur-sm hover:border-white/25 hover:bg-slate-900/80'
                  } ${isLocked ? 'opacity-65' : ''}`}
                >
                  {/* [F] Keycap on selected row, small dot spacer otherwise */}
                  {isSelected ? (
                    <span
                      className={`flex h-5 min-w-[22px] shrink-0 items-center justify-center rounded-md border px-1 font-mono text-[10px] font-black shadow-sm ${
                        isLocked
                          ? 'border-rose-300/50 bg-rose-500/25 text-rose-200'
                          : 'border-amber-200 bg-amber-300 text-slate-950'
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
                        className="h-3.5 w-3.5 text-amber-300"
                        aria-label="Prioritized"
                      />
                    )}
                    {candidate.hazardWarning === 'sharp' && (
                      <AlertTriangle
                        className="h-3.5 w-3.5 text-rose-400"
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
              className="mx-auto flex cursor-pointer items-center gap-1 rounded-full border border-white/10 bg-slate-950/75 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-300 backdrop-blur-sm transition hover:bg-slate-900"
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
