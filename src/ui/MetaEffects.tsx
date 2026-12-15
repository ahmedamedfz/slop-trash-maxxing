export interface MetaEffectsProps {
  recoilTimerSec: number;
  dirtyFeedbackTimerSec: number;
  exhaustedTimerSec: number;
}

export function MetaEffects({
  recoilTimerSec,
  dirtyFeedbackTimerSec,
  exhaustedTimerSec,
}: MetaEffectsProps) {
  const hasSharp = recoilTimerSec > 0;
  const hasDirty = dirtyFeedbackTimerSec > 0;
  const hasExhausted = exhaustedTimerSec > 0;

  if (!hasSharp && !hasDirty && !hasExhausted) return null;

  const sharpOpacity = hasSharp ? Math.min(1, Math.max(0.25, recoilTimerSec / 0.45)) : 0;
  const dirtyOpacity = hasDirty ? Math.min(1, Math.max(0.2, dirtyFeedbackTimerSec / 1.2)) : 0;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-10 overflow-hidden"
      aria-hidden="true"
    >
      {/* Sharp injury: red radial edge pulse */}
      {hasSharp && (
        <div
          className="absolute inset-0 transition-opacity duration-100"
          style={{
            opacity: sharpOpacity,
            background:
              'radial-gradient(ellipse at center, transparent 48%, rgba(225, 29, 72, 0.28) 78%, rgba(190, 18, 60, 0.62) 100%)',
          }}
        />
      )}

      {/* Dirty without gloves: warm-muddy / amber grime edge vignette */}
      {hasDirty && (
        <div
          className="absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: dirtyOpacity,
            background:
              'radial-gradient(ellipse at center, transparent 52%, rgba(146, 98, 34, 0.24) 80%, rgba(92, 61, 20, 0.52) 100%)',
          }}
        />
      )}

      {/* Exhausted (0 stamina): soft dark breathing vignette */}
      {hasExhausted && (
        <div
          className="absolute inset-0 animate-pulse"
          style={{
            background:
              'radial-gradient(ellipse at center, transparent 38%, rgba(15, 23, 42, 0.45) 75%, rgba(2, 6, 23, 0.72) 100%)',
          }}
        />
      )}
    </div>
  );
}
